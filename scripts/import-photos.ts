// Imports photos for the portfolio.
//
//   pnpm photos:import [dir]     (default dir: ~/Downloads/blog)
//
// `dir` is meant to be an Apple Photos export (File > Export, JPEG, "File Name: Use File
// Name"), and exporting the same photos again over it is fine. For each JPEG in `dir`:
//   - writes resized, metadata-stripped copies to public/photos/<id>/
//     (<width>.avif at several widths, plus one <FALLBACK_WIDTH>.jpg)
//   - records what the camera captured (EXIF, size, GPS) in
//     src/data/photos.generated.json, which this script owns and rewrites
//   - adds a stub to src/data/photos.yaml for new photos. That file is yours:
//     titles, alt text, cities and location overrides go there. The stub's title
//     and alt text come from the photo's Title and Caption in Photos, if it has
//     them. Entries you've edited are never changed by this script.
//   - looks up the city, state and country for photos with a location (your
//     `location` in photos.yaml, else the camera's GPS) from OpenStreetMap's
//     Nominatim service, at most one request per second. Results are kept in
//     the generated JSON and only looked up again if the coordinates change.
//   - renders a small map of that location for the photo's page, in light and
//     dark (public/photos/<id>/map-{light,dark}.webp), with headless Chromium
//     (`chromium` on PATH, or CHROMIUM_PATH) and OpenFreeMap's tiles. Like
//     places, maps are only rendered again if the coordinates change.
//
// Originals are never copied into the repo. Re-running is safe: a photo is only
// re-encoded when its pixels (or the settings below) change, so re-exporting an
// edited photo updates it and re-exporting an unchanged one does nothing.
//
// Flags: --force (re-encode images), --no-geocode (skip place lookups),
//        --no-maps (skip map images), --prune (remove photos whose originals
//        are no longer in `dir`)
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import exifr from 'exifr';
import sharp from 'sharp';
import type { Browser } from 'playwright-core';
import { type Document, parseDocument } from 'yaml';
import { launchChromium } from '../src/lib/chromium.ts';

/** The fields we use from exifr's output. */
interface Exif {
  DateTimeOriginal?: string;
  OffsetTimeOriginal?: string;
  Orientation?: number;
  Make?: string;
  Model?: string;
  LensModel?: string;
  FocalLength?: number;
  FocalLengthIn35mmFormat?: number;
  FNumber?: number;
  ExposureTime?: number;
  ISO?: number;
  latitude?: number;
  longitude?: number;
  title?: TextField;
  description?: TextField;
  ObjectName?: TextField;
  Caption?: TextField;
}

/** exifr returns some XMP fields as objects with a `value`, and IPTC fields as strings. */
type TextField = string | { value?: string };

interface Coordinates {
  lat: number;
  lon: number;
}

interface Place extends Coordinates {
  city?: string;
  state?: string;
  stateCode?: string;
  country?: string;
  countryCode?: string;
}

/** A photo's entry in photos.yaml. */
interface YamlEntry {
  title?: string;
  alt?: string;
  city?: string;
  location?: Coordinates;
  hidden?: boolean;
}

/** A photo's record in photos.generated.json. */
type PhotoRecord = ReturnType<typeof describe> & {
  place?: Place;
  /** Identifies what the map images were rendered with (see mapKey). */
  map?: string;
};

type Source = Awaited<ReturnType<typeof readSource>>;
type EncodedCopies = Pick<PhotoRecord, 'width' | 'height' | 'widths' | 'color'>;

const WIDTHS = [480, 960, 1600, 2400];
const FALLBACK_WIDTH = 960;
// Encoding takes up most of the import's time. Effort 4 is ~3x faster than 6, and the
// files are barely larger. It's ~5x slower than 3, but the files are ~15% smaller.
const AVIF = { quality: 55, effort: 4 };
// How many photos to encode at once. This is low because each encode is already
// multi-threaded.
const CONCURRENCY = 4;
const JPEG = { quality: 80, mozjpeg: true };

const args = process.argv.slice(2);
const force = args.includes('--force');
const geocode = !args.includes('--no-geocode');
const maps = !args.includes('--no-maps');
const prune = args.includes('--prune');
const srcDir = args.find((a) => !a.startsWith('--')) ?? join(homedir(), 'Downloads/blog');

const root = new URL('../', import.meta.url);
const outRoot = new URL('public/photos/', root);
const generatedPath = new URL('src/data/photos.generated.json', root);
const yamlPath = new URL('src/data/photos.yaml', root);

/** "2026:08:09 02:11:45" + "-04:00" -> "2026-08-09T02:11:45-04:00" */
function captureTime(exif: Exif): string | undefined {
  // This is a string, as written by the camera, because exifr is called with
  // reviveValues: false.
  const raw = exif.DateTimeOriginal;
  if (!raw) return undefined;
  const localTime = raw.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T');
  const offset = exif.OffsetTimeOriginal ?? '';
  return localTime + offset;
}

/** Trims a string. Returns undefined if it's blank or isn't a string. */
function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return value.trim() || undefined;
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Returns the text of an XMP or IPTC field, or undefined if it's missing or blank. */
function metadataText(field: TextField | undefined): string | undefined {
  const raw = typeof field === 'object' ? field?.value : field;
  // exifr leaves XML entities encoded.
  return clean(raw)?.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ENTITIES[name]);
}

/** Rounds a number to `places` decimals. Returns undefined if it isn't a number. */
function round(value: number, places: number): number;
function round(value: number | undefined, places: number): number | undefined;
function round(value: number | undefined, places: number): number | undefined {
  if (typeof value !== 'number') return undefined;
  return Number(value.toFixed(places));
}

function photoId(file: string, takenAt: string | undefined): string {
  const stem = basename(file, extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return takenAt ? `${takenAt.slice(0, 10)}-${stem}` : stem;
}

/** Returns the location set in photos.yaml, or else the camera's GPS, if there is either. */
function photoLocation(photo: PhotoRecord, edited: Map<string, YamlEntry>): Coordinates | undefined {
  return edited.get(photo.id)?.location ?? photo.gps;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Place lookup ---------------------------------------------------------------

const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
// Nominatim's usage policy asks for an identifying User-Agent and <= 1 request/second.
const USER_AGENT = 'jacklew.is-photo-import/1.0 (+https://jacklew.is)';
let lastRequest = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Looks up the city, state and country at a coordinate with OpenStreetMap's Nominatim. */
async function reverseGeocode({ lat, lon }: Coordinates): Promise<Place> {
  const wait = lastRequest + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();

  const url = new URL(NOMINATIM);
  url.search = new URLSearchParams({
    format: 'jsonv2',
    lat: String(lat),
    lon: String(lon),
    zoom: '10',
    addressdetails: '1',
    'accept-language': 'en',
  }).toString();
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Nominatim ${res.status} for ${lat},${lon}`);
  const { address = {} } = (await res.json()) as { address?: Record<string, string | undefined> };

  return {
    lat,
    lon,
    city: address.city ?? address.town ?? address.village ?? address.hamlet ?? address.municipality ?? address.county,
    state: address.state ?? address.region,
    // "US-MI" -> "MI"
    stateCode: address['ISO3166-2-lvl4']?.split('-')[1],
    country: address.country,
    countryCode: address.country_code?.toUpperCase(),
  };
}

/** Cache key for place lookups: the coordinates rounded to 3 decimals (about 100 m). */
function placeKey({ lat, lon }: Coordinates): string {
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

/**
 * Sets `place` on each photo that has a location, reusing earlier lookups when possible.
 * Returns the number of new lookups.
 */
async function addPlaces(photos: PhotoRecord[], edited: Map<string, YamlEntry>): Promise<number> {
  const cache = new Map<string, Place>();
  for (const photo of photos) {
    if (photo.place) cache.set(placeKey(photo.place), photo.place);
  }

  let lookedUp = 0;
  for (const photo of photos) {
    const coords = photoLocation(photo, edited);
    if (!coords) {
      delete photo.place;
      continue;
    }
    const cached = cache.get(placeKey(coords));
    if (cached) {
      photo.place = { ...cached, lat: coords.lat, lon: coords.lon };
      continue;
    }
    try {
      photo.place = await reverseGeocode(coords);
      cache.set(placeKey(coords), photo.place);
      lookedUp++;
      const { city, state, country } = photo.place;
      console.log(`  place ${photo.id}: ${[city, state, country].filter(Boolean).join(', ')}`);
    } catch (err) {
      console.warn(`  place ${photo.id}: lookup failed (${errorMessage(err)}); will retry next run`);
    }
  }
  return lookedUp;
}

// Map images ----------------------------------------------------------------

// Keep these the same as the interactive map's styles (src/components/photos/PhotoMap.astro).
const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
// Sizes are in CSS pixels, rendered at 2x. The height matches the map on the photo page,
// and the width is enough for the page's widest layout. Narrower layouts crop the sides,
// which keeps the photo's location centred.
const MAP = { width: 1000, height: 192, zoom: 10, scale: 2 };
const MAP_WEBP = { quality: 75 };
// This is part of each map's key (see mapKey), so changing any of these settings, or
// their names, makes the next import render every map again.
const MAP_SETTINGS = JSON.stringify({ MAP_STYLES, MAP, MAP_WEBP });

const MAPLIBRE = new URL('node_modules/maplibre-gl/dist/', root);
const MAP_ORIGIN = 'http://maps.local';
const MAP_PAGE = `<!doctype html>
<link rel="stylesheet" href="/maplibre-gl.css">
<style>html, body, #map { width: 100%; height: 100%; margin: 0; }</style>
<div id="map"></div>
<script type="module">
  import { Map, setWorkerUrl } from '/maplibre-gl.mjs';
  setWorkerUrl('/maplibre-gl-worker.mjs');
  window.renderMap = (style, center, zoom) =>
    new Promise((resolve, reject) => {
      const map = new Map({ container: 'map', style, center, zoom, interactive: false, attributionControl: false, fadeDuration: 0 });
      map.once('idle', resolve);
      map.once('error', (e) => reject(new Error(e.error?.message ?? 'map error')));
    });
</script>`;

type RenderMap = (style: string, center: [number, number], zoom: number) => Promise<void>;

declare global {
  interface Window {
    /** Only defined in the page that MAP_PAGE loads. */
    renderMap: RenderMap;
  }
}

/** Renders the map at `coords` in each theme to public/photos/<id>/map-<theme>.webp. */
async function renderMap(browser: Browser, id: string, { lat, lon }: Coordinates): Promise<void> {
  for (const [theme, style] of Object.entries(MAP_STYLES)) {
    const page = await browser.newPage({
      viewport: { width: MAP.width, height: MAP.height },
      deviceScaleFactor: MAP.scale,
    });
    try {
      // Serve the page and MapLibre locally. Only the tiles and styles are fetched from
      // OpenFreeMap.
      await page.route(`${MAP_ORIGIN}/**`, (route) => {
        const path = new URL(route.request().url()).pathname;
        return path === '/'
          ? route.fulfill({ contentType: 'text/html', body: MAP_PAGE })
          : route.fulfill({ path: fileURLToPath(new URL(`.${path}`, MAPLIBRE)) });
      });
      await page.goto(`${MAP_ORIGIN}/`);
      await page.waitForFunction(() => 'renderMap' in window);
      await page.evaluate(({ style, lat, lon, zoom }) => window.renderMap(style, [lon, lat], zoom), {
        style,
        lat,
        lon,
        zoom: MAP.zoom,
      });
      const png = await page.screenshot({ type: 'png' });
      await sharp(png)
        .webp(MAP_WEBP)
        .toFile(fileURLToPath(new URL(`${id}/map-${theme}.webp`, outRoot)));
    } finally {
      await page.close();
    }
  }
}

/** Identifies the settings and coordinates that a photo's map images were rendered with. */
function mapKey({ lat, lon }: Coordinates): string {
  const hash = createHash('sha256').update(`${MAP_SETTINGS}${lat},${lon}`);
  return hash.digest('base64url').slice(0, 16);
}

/** Whether a photo's map images exist for both themes. */
async function mapImagesExist(id: string): Promise<boolean> {
  const light = await exists(new URL(`${id}/map-light.webp`, outRoot));
  const dark = await exists(new URL(`${id}/map-dark.webp`, outRoot));
  return light && dark;
}

/**
 * Renders map images for the photos that have a location, except those whose images are
 * already up to date. Returns the number of photos whose maps were rendered.
 */
async function addMaps(photos: PhotoRecord[], edited: Map<string, YamlEntry>): Promise<number> {
  const outdated: { photo: PhotoRecord; coords: Coordinates; key: string }[] = [];
  for (const photo of photos) {
    const coords = photoLocation(photo, edited);
    if (!coords) {
      delete photo.map;
      continue;
    }
    const key = mapKey(coords);
    const upToDate = photo.map === key && (await mapImagesExist(photo.id));
    if (!upToDate) outdated.push({ photo, coords, key });
  }
  if (outdated.length === 0) return 0;

  let browser: Browser;
  try {
    browser = await launchChromium();
  } catch (err) {
    console.warn(`  maps: couldn't start Chromium (${errorMessage(err)}); set CHROMIUM_PATH, or use --no-maps`);
    return 0;
  }
  let rendered = 0;
  try {
    for (const { photo, coords, key } of outdated) {
      try {
        await renderMap(browser, photo.id, coords);
        photo.map = key;
        rendered++;
        console.log(`  map   ${photo.id}`);
      } catch (err) {
        console.warn(`  map   ${photo.id}: failed (${errorMessage(err)}); will retry next run`);
      }
    }
  } finally {
    await browser.close();
  }
  return rendered;
}

async function exists(url: URL): Promise<boolean> {
  return stat(url).then(
    () => true,
    () => false,
  );
}

/** Runs `fn` over `items`, at most `limit` at a time. */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  async function worker() {
    while (queue.length > 0) {
      await fn(queue.shift()!);
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
}

// This is part of each photo's fingerprint, so changing any of these settings, or their
// names, makes the next import encode every photo again.
const ENCODING = JSON.stringify({ WIDTHS, FALLBACK_WIDTH, AVIF, JPEG });

// JPEG segment markers (the byte after 0xff).
const START_OF_SCAN = 0xda;
const APP1 = 0xe1; // EXIF and XMP
const APP13 = 0xed; // IPTC
const COMMENT = 0xfe;
const METADATA_MARKERS = [APP1, APP13, COMMENT];

/**
 * Hashes everything that affects a photo's encoded copies: the JPEG's image data, its
 * orientation, and the encoding settings. The JPEG's metadata segments are left out,
 * because exporting a photo again can rewrite them without changing the pixels.
 */
function fingerprint(buf: Buffer, orientation: number | undefined): string {
  const hash = createHash('sha256')
    .update(ENCODING)
    .update(String(orientation ?? 1));
  let offset = 2; // skip the start-of-image marker
  // Each segment is 0xff, a marker byte, and a two-byte length that counts itself but
  // not the marker.
  while (offset + 4 <= buf.length && buf[offset] === 0xff) {
    const marker = buf[offset + 1];
    if (marker === START_OF_SCAN) break; // the rest of the file is image data
    const end = offset + 2 + buf.readUInt16BE(offset + 2);
    if (!METADATA_MARKERS.includes(marker)) hash.update(buf.subarray(offset, end));
    offset = end;
  }
  hash.update(buf.subarray(offset));
  return hash.digest('base64url').slice(0, 22);
}

/** Reads a JPEG's metadata, without decoding the image. */
async function readSource(file: string) {
  const path = join(srcDir, file);
  const buf = await readFile(path);
  const options = { tiff: true, exif: true, gps: true, xmp: true, iptc: true, reviveValues: false };
  // exifr returns undefined for a JPEG with no metadata.
  const exif = ((await exifr.parse(buf, options)) ?? {}) as Exif;
  const takenAt = captureTime(exif);
  return {
    file,
    path,
    exif,
    takenAt,
    id: photoId(file, takenAt),
    hash: fingerprint(buf, exif.Orientation),
    // Apple Photos writes a photo's Title and Caption to XMP and IPTC when exporting.
    title: metadataText(exif.title) ?? metadataText(exif.ObjectName),
    alt: metadataText(exif.description) ?? metadataText(exif.Caption),
  };
}

/** Writes the resized copies to public/photos/<id>/, replacing any there. */
async function encode({ id, path }: Source): Promise<EncodedCopies> {
  // With no arguments, rotate() applies the EXIF orientation.
  const image = sharp(path).rotate();
  // metadata() describes the file before rotation. Orientations 5 to 8 turn the photo on
  // its side, so its displayed width is the stored height.
  const stored = await image.metadata();
  const onItsSide = (stored.orientation ?? 1) >= 5;
  const width = onItsSide ? stored.height : stored.width;
  const height = onItsSide ? stored.width : stored.height;

  // Never upscale: a photo narrower than the largest width gets a copy at its own width.
  const widths = WIDTHS.filter((w) => w < width);
  if (width <= Math.max(...WIDTHS)) widths.push(width);

  // Write to a temporary folder and then rename it, so an interrupted run never leaves
  // a half-written photo folder behind.
  const tmp = new URL(`.${id}.tmp/`, outRoot);
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  const out = (name: string) => fileURLToPath(new URL(name, tmp));
  // sharp drops all metadata (EXIF, GPS, XMP) from its output by default.
  const [{ dominant }] = await Promise.all([
    image.clone().stats(),
    ...widths.map((w) =>
      image
        .clone()
        .resize({ width: w })
        .avif(AVIF)
        .toFile(out(`${w}.avif`)),
    ),
    image
      .clone()
      .resize({ width: Math.min(FALLBACK_WIDTH, width) })
      .jpeg(JPEG)
      .toFile(out(`${FALLBACK_WIDTH}.jpg`)),
  ]).catch(async (err: unknown) => {
    await rm(tmp, { recursive: true, force: true });
    throw err;
  });
  const dir = new URL(`${id}/`, outRoot);
  await rm(dir, { recursive: true, force: true });
  await rename(tmp, dir);

  const hexChannels = [dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, '0'));
  const color = `#${hexChannels.join('')}`;
  return { width, height, widths, color };
}

/** Builds a photo's record for photos.generated.json. */
function describe(
  { id, file, hash, exif, takenAt }: Source,
  { width, height, widths, color }: { width: number; height: number; widths: number[]; color: string },
) {
  const gps =
    typeof exif.latitude === 'number' && typeof exif.longitude === 'number'
      ? { lat: round(exif.latitude, 6), lon: round(exif.longitude, 6) }
      : undefined;

  return {
    id,
    source: file,
    sourceHash: hash,
    width,
    height,
    widths,
    color,
    takenAt,
    camera: {
      make: clean(exif.Make),
      model: clean(exif.Model),
      lens: clean(exif.LensModel),
      focalLength: round(exif.FocalLength, 2),
      focalLength35mm: exif.FocalLengthIn35mmFormat,
      aperture: round(exif.FNumber, 1),
      exposureTime: exif.ExposureTime,
      iso: exif.ISO,
    },
    gps,
  };
}

const doc: Document = parseDocument(
  await readFile(yamlPath, 'utf8').catch(
    () => `# Hand-edited details for each photo, keyed by id (see photos.generated.json).
# Every field is optional:
#   title     shown on the photo page
#   alt       alt text, which should describe what's in the photo
#   city      e.g. "Ann Arbor, MI". Photos are grouped and tagged by this.
#             Leave blank to use the place looked up from the photo's location.
#   location  { lat, lon } to set or override (e.g. coarsen) the camera's GPS.
#             The import script looks up the city for it.
#   hidden    true to leave a photo out of the site
`,
  ),
);
if (!doc.contents) doc.contents = doc.createNode({});
// An `id:` line with nothing after it is parsed as null, so treat it as an empty entry.
const yamlEntries = (doc.toJS() ?? {}) as Record<string, YamlEntry | null>;
const edited = new Map(Object.entries(yamlEntries).map(([id, entry]) => [id, entry ?? {}]));

const files = (await readdir(srcDir)).filter((f) => /\.jpe?g$/i.test(f)).sort();
console.log(`Importing ${files.length} photos from ${srcDir}`);

const sources: Source[] = [];
await pool(files, CONCURRENCY, async (file) => {
  sources.push(await readSource(file));
});
sources.sort((a, b) => a.file.localeCompare(b.file));
const clashes = [...Map.groupBy(sources, (s) => s.id)].filter(([, group]) => group.length > 1);
if (clashes.length) {
  console.error('These photos would get the same id; rename one of each set and re-run:');
  for (const [id, group] of clashes) console.error(`  ${id}: ${group.map((s) => s.file).join(', ')}`);
  process.exit(1);
}

const previous = JSON.parse(await readFile(generatedPath, 'utf8').catch(() => '[]')) as PhotoRecord[];
const byId = new Map(previous.map((p) => [p.id, p]));
let encoded = 0;
let failed = 0;
await pool(sources, CONCURRENCY, async (src) => {
  const prev = byId.get(src.id);
  const upToDate = prev?.sourceHash === src.hash && (await exists(new URL(`${src.id}/`, outRoot)));
  // The dimensions, widths and color of the encoded copies.
  let copies: EncodedCopies | undefined = prev;
  if (force || !copies || !upToDate) {
    try {
      copies = await encode(src);
      encoded++;
      console.log(`  wrote ${src.id} (${copies.widths.join(', ')})`);
    } catch (err) {
      // Keep whatever was published before, and try again next run.
      failed++;
      console.error(`  failed ${src.id} (${src.file}): ${errorMessage(err)}`);
      return;
    }
  }
  // Keep the previous place and map for now. addPlaces() and addMaps() replace them if the
  // photo's location has changed.
  byId.set(src.id, { ...describe(src, copies), place: prev?.place, map: prev?.map });
});
console.log(`Encoded ${encoded}, unchanged ${sources.length - encoded - failed}${failed ? `, failed ${failed}` : ''}.`);

/** Whether a photos.yaml entry is missing or hasn't been filled in. */
function isStub(entry: YamlEntry = {}): boolean {
  return Object.values(entry).every((v: unknown) => v === '' || v == null);
}

/** Adds or replaces a photo's entry in photos.yaml, with one field per line. */
function setYamlEntry(id: string, fields: YamlEntry): void {
  const entry = doc.createNode(fields);
  entry.flow = false;
  doc.set(id, entry);
}

// Find photos from earlier imports whose originals aren't in this folder. A photo also
// ends up here if its date or file name changed, because that gives it a new id.
const present = new Set(sources.map((s) => s.id));
const missing = [...byId.values()].filter((p) => !present.has(p.id));
if (missing.length && !prune) {
  console.warn(
    `${missing.length} published photo(s) have no original in ${srcDir}; re-run with --prune to remove them:`,
  );
  for (const p of missing) console.warn(`  ${p.id} (${p.source})`);
}
if (prune) {
  for (const p of missing) {
    byId.delete(p.id);
    await rm(new URL(`${p.id}/`, outRoot), { recursive: true, force: true });
    // Drop its YAML entry only if it's an untouched stub. Keep anything you wrote.
    const untouched = isStub(edited.get(p.id));
    if (untouched) doc.delete(p.id);
    console.log(`  pruned ${p.id}${untouched ? '' : ' (kept its photos.yaml entry, which has your edits)'}`);
  }
}

const generated = [...byId.values()].sort((a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? ''));
if (geocode) {
  const lookedUp = await addPlaces(generated, edited);
  if (lookedUp)
    console.log(`Looked up ${lookedUp} place${lookedUp === 1 ? '' : 's'} (data © OpenStreetMap contributors).`);
}
if (maps) {
  const rendered = await addMaps(generated, edited);
  if (rendered)
    console.log(
      `Rendered ${rendered} map${rendered === 1 ? '' : 's'} (© OpenFreeMap, OpenMapTiles, OpenStreetMap contributors).`,
    );
}
await mkdir(new URL('src/data/', root), { recursive: true });
await writeFile(generatedPath, JSON.stringify(generated, null, 2) + '\n');

// Add stubs for new photos to the hand-edited YAML, keeping existing entries and comments.
// Existing stubs that you haven't filled in get the photo's Title and Caption from Photos.
let added = 0;
for (const { id, title, alt } of sources) {
  if (!byId.has(id)) continue; // failed to import
  if (!doc.has(id)) {
    setYamlEntry(id, { title: title ?? '', alt: alt ?? '', city: '' });
    added++;
  } else if ((title || alt) && isStub(edited.get(id))) {
    const fields: YamlEntry = { title: '', alt: '', city: '', ...edited.get(id) };
    if (title) fields.title = title;
    if (alt) fields.alt = alt;
    setYamlEntry(id, fields);
  }
}
await writeFile(yamlPath, doc.toString());
console.log(`Done. ${added} new ${added === 1 ? 'entry' : 'entries'} in src/data/photos.yaml.`);
if (failed) process.exitCode = 1;
