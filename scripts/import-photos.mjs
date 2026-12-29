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
//     them; entries you've edited are never changed by this script.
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
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import exifr from 'exifr';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { parseDocument } from 'yaml';

const WIDTHS = [480, 960, 1600, 2400];
const FALLBACK_WIDTH = 960;
// effort 4 is ~3x faster than 6 for a barely different file size, but ~5x slower than 3
// for files ~15% smaller. Encoding is most of the import's time.
const AVIF = { quality: 55, effort: 4 };
// Photos encoded at once; each encode is already multi-threaded.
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
function captureTime(exif) {
  // A string, as written by the camera: exifr is called with reviveValues: false.
  const raw = exif.DateTimeOriginal;
  if (!raw) return undefined;
  return raw.replace(/^(\d{4}):(\d{2}):(\d{2}) /, '$1-$2-$3T') + (exif.OffsetTimeOriginal ?? '');
}

const pad = (n) => String(n).padStart(2, '0');
const clean = (s) => (typeof s === 'string' && s.trim() ? s.trim() : undefined);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** An XMP ({ value }) or IPTC (string) text field; exifr leaves XML entities encoded. */
const text = (v) => clean(typeof v === 'object' ? v?.value : v)?.replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e]);
const round = (n, places) => (typeof n === 'number' ? Number(n.toFixed(places)) : undefined);

function photoId(file, takenAt) {
  const stem = basename(file, extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return takenAt ? `${takenAt.slice(0, 10)}-${stem}` : stem;
}

// Place lookup ---------------------------------------------------------------

const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
// Nominatim's usage policy asks for an identifying User-Agent and <= 1 request/second.
const USER_AGENT = 'jacklew.is-photo-import/1.0 (+https://jacklew.is)';
let lastRequest = 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** City/state/country for a coordinate, via OpenStreetMap Nominatim. */
async function reverseGeocode({ lat, lon }) {
  const wait = lastRequest + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequest = Date.now();

  const url = new URL(NOMINATIM);
  url.search = new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: '10', addressdetails: '1', 'accept-language': 'en' });
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new Error(`Nominatim ${res.status} for ${lat},${lon}`);
  const { address = {} } = await res.json();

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

/** Adds `place` to each photo with coordinates, reusing earlier lookups when possible. */
async function addPlaces(photos, edited) {
  const cache = new Map();
  const key = ({ lat, lon }) => `${lat.toFixed(3)},${lon.toFixed(3)}`;
  for (const photo of photos) if (photo.place) cache.set(key(photo.place), photo.place);

  let looked = 0;
  for (const photo of photos) {
    const coords = edited.get(photo.id)?.location ?? photo.gps;
    if (!coords) {
      delete photo.place;
      continue;
    }
    const cached = cache.get(key(coords));
    if (cached) {
      photo.place = { ...cached, lat: coords.lat, lon: coords.lon };
      continue;
    }
    try {
      photo.place = await reverseGeocode(coords);
      cache.set(key(coords), photo.place);
      looked++;
      console.log(`  place ${photo.id}: ${[photo.place.city, photo.place.state, photo.place.country].filter(Boolean).join(', ')}`);
    } catch (err) {
      console.warn(`  place ${photo.id}: lookup failed (${err.message}); will retry next run`);
    }
  }
  return looked;
}

// Map images ----------------------------------------------------------------

// Same map styles as the site's interactive map (src/components/photos/PhotoMap.astro).
const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
};
// CSS pixels, rendered at 2x. As tall as the map on the photo page and wide enough
// for its widest layout; narrower layouts crop the sides, keeping the photo centred.
const MAP = { width: 1000, height: 192, zoom: 10, scale: 2 };
const MAP_WEBP = { quality: 75 };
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

async function launchBrowser() {
  const executablePath =
    process.env.CHROMIUM_PATH ?? execFileSync('which', ['chromium'], { encoding: 'utf8' }).trim();
  // A stray LD_LIBRARY_PATH can load libraries built against a different glibc
  // than the browser's, which makes it exit at startup.
  const { LD_LIBRARY_PATH: _ignored, ...env } = process.env;
  return chromium.launch({ executablePath, env });
}

/** Renders the map at `coords` in each theme to public/photos/<id>/map-<theme>.webp. */
async function renderMap(browser, id, { lat, lon }) {
  for (const [theme, style] of Object.entries(MAP_STYLES)) {
    const page = await browser.newPage({ viewport: { width: MAP.width, height: MAP.height }, deviceScaleFactor: MAP.scale });
    try {
      // MapLibre comes from node_modules; tiles and styles from OpenFreeMap.
      await page.route(`${MAP_ORIGIN}/**`, (route) => {
        const path = new URL(route.request().url()).pathname;
        return path === '/'
          ? route.fulfill({ contentType: 'text/html', body: MAP_PAGE })
          : route.fulfill({ path: fileURLToPath(new URL(`.${path}`, MAPLIBRE)) });
      });
      await page.goto(`${MAP_ORIGIN}/`);
      await page.waitForFunction(() => 'renderMap' in window);
      await page.evaluate(([style, center, zoom]) => window.renderMap(style, center, zoom), [style, [lon, lat], MAP.zoom]);
      const png = await page.screenshot({ type: 'png' });
      await sharp(png).webp(MAP_WEBP).toFile(fileURLToPath(new URL(`${id}/map-${theme}.webp`, outRoot)));
    } finally {
      await page.close();
    }
  }
}

/** Renders map images for photos with coordinates, unless they're up to date. */
async function addMaps(photos, edited) {
  const todo = [];
  for (const photo of photos) {
    const coords = edited.get(photo.id)?.location ?? photo.gps;
    if (!coords) {
      delete photo.map;
      continue;
    }
    // Which settings and coordinates the images were made with.
    const key = createHash('sha256').update(`${MAP_SETTINGS}${coords.lat},${coords.lon}`).digest('base64url').slice(0, 16);
    const current =
      photo.map === key &&
      (await exists(new URL(`${photo.id}/map-light.webp`, outRoot))) &&
      (await exists(new URL(`${photo.id}/map-dark.webp`, outRoot)));
    if (!current) todo.push({ photo, coords, key });
  }
  if (!todo.length) return 0;

  let browser;
  try {
    browser = await launchBrowser();
  } catch (err) {
    console.warn(`  maps: couldn't start Chromium (${err.message}); set CHROMIUM_PATH, or use --no-maps`);
    return 0;
  }
  let rendered = 0;
  try {
    for (const { photo, coords, key } of todo) {
      try {
        await renderMap(browser, photo.id, coords);
        photo.map = key;
        rendered++;
        console.log(`  map   ${photo.id}`);
      } catch (err) {
        console.warn(`  map   ${photo.id}: failed (${err.message}); will retry next run`);
      }
    }
  } finally {
    await browser.close();
  }
  return rendered;
}

async function exists(url) {
  return stat(url).then(
    () => true,
    () => false,
  );
}

/** Runs `fn` over `items`, at most `limit` at a time. */
async function pool(items, limit, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (let item; (item = queue.shift()); ) await fn(item);
    }),
  );
}

const ENCODING = JSON.stringify({ WIDTHS, FALLBACK_WIDTH, AVIF, JPEG });

/**
 * Hash of what the encoded copies are made from: the JPEG without its EXIF, XMP, IPTC and
 * comment segments (which re-exports can rewrite without changing the pixels), plus the
 * orientation and the encoding settings.
 */
function fingerprint(buf, orientation) {
  const hash = createHash('sha256').update(ENCODING).update(String(orientation ?? 1));
  let i = 2; // after the start-of-image marker
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda) break; // start of scan; the rest is image data
    const end = i + 2 + buf.readUInt16BE(i + 2);
    if (marker !== 0xe1 && marker !== 0xed && marker !== 0xfe) hash.update(buf.subarray(i, end));
    i = end;
  }
  return hash.update(buf.subarray(i)).digest('base64url').slice(0, 22);
}

/** Reads a source's metadata, without decoding it. */
async function readSource(file) {
  const path = join(srcDir, file);
  const buf = await readFile(path);
  const exif =
    (await exifr.parse(buf, { tiff: true, exif: true, gps: true, xmp: true, iptc: true, reviveValues: false })) ?? {};
  const takenAt = captureTime(exif);
  return {
    file,
    path,
    exif,
    takenAt,
    id: photoId(file, takenAt),
    hash: fingerprint(buf, exif.Orientation),
    // Apple Photos writes a photo's Title and Caption to XMP and IPTC when exporting.
    title: text(exif.title) ?? text(exif.ObjectName),
    alt: text(exif.description) ?? text(exif.Caption),
  };
}

/** Writes the resized copies to public/photos/<id>/, replacing any there. */
async function encode({ id, path }) {
  // Auto-rotate so width/height match what's displayed.
  const image = sharp(path).rotate();
  const { width, height } = await image.metadata().then((m) =>
    (m.orientation ?? 1) >= 5 ? { width: m.height, height: m.width } : m,
  );
  const widths = WIDTHS.filter((w) => w < width).concat(width > WIDTHS.at(-1) ? [] : [width]);

  // Write to a temporary folder and swap it in, so an interrupted run never leaves a
  // half-written one behind.
  const tmp = new URL(`.${id}.tmp/`, outRoot);
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  const out = (name) => fileURLToPath(new URL(name, tmp));
  // sharp drops all metadata (EXIF, GPS, XMP) by default, so outputs carry none.
  const [{ dominant }] = await Promise.all([
    image.clone().stats(),
    ...widths.map((w) => image.clone().resize({ width: w }).avif(AVIF).toFile(out(`${w}.avif`))),
    image
      .clone()
      .resize({ width: Math.min(FALLBACK_WIDTH, width) })
      .jpeg(JPEG)
      .toFile(out(`${FALLBACK_WIDTH}.jpg`)),
  ]).catch(async (err) => {
    await rm(tmp, { recursive: true, force: true });
    throw err;
  });
  const dir = new URL(`${id}/`, outRoot);
  await rm(dir, { recursive: true, force: true });
  await rename(tmp, dir);

  const color = `#${[dominant.r, dominant.g, dominant.b].map((c) => pad(c.toString(16))).join('')}`;
  return { width, height, widths, color };
}

/** The generated record for a photo. */
function describe({ id, file, hash, exif, takenAt }, { width, height, widths, color }) {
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

const doc = parseDocument(
  await readFile(yamlPath, 'utf8').catch(
    () => `# Hand-edited details for each photo, keyed by id (see photos.generated.json).
# Every field is optional:
#   title     shown on the photo page
#   alt       alt text; describe what's in the photo
#   city      e.g. "Ann Arbor, MI"; photos are grouped and tagged by this.
#             Leave blank to use the place looked up from the photo's location.
#   location  { lat, lon } to set or override (e.g. coarsen) the camera's GPS;
#             the import script looks up the city for it
#   hidden    true to leave a photo out of the site
`,
  ),
);
if (!doc.contents) doc.contents = doc.createNode({});
const edited = new Map(Object.entries(doc.toJS() ?? {}).map(([id, e]) => [id, e ?? {}]));

const files = (await readdir(srcDir)).filter((f) => /\.jpe?g$/i.test(f)).sort();
console.log(`Importing ${files.length} photos from ${srcDir}`);

const sources = [];
await pool(files, CONCURRENCY, async (file) => sources.push(await readSource(file)));
sources.sort((a, b) => a.file.localeCompare(b.file));
const clashes = [...Map.groupBy(sources, (s) => s.id)].filter(([, group]) => group.length > 1);
if (clashes.length) {
  console.error('These photos would get the same id; rename one of each set and re-run:');
  for (const [id, group] of clashes) console.error(`  ${id}: ${group.map((s) => s.file).join(', ')}`);
  process.exit(1);
}

const previous = JSON.parse(await readFile(generatedPath, 'utf8').catch(() => '[]'));
const byId = new Map(previous.map((p) => [p.id, p]));
let encoded = 0;
let failed = 0;
await pool(sources, CONCURRENCY, async (src) => {
  const prev = byId.get(src.id);
  let pixels = prev;
  if (force || prev?.sourceHash !== src.hash || !(await exists(new URL(`${src.id}/`, outRoot)))) {
    try {
      pixels = await encode(src);
      encoded++;
      console.log(`  wrote ${src.id} (${pixels.widths.join(', ')})`);
    } catch (err) {
      // Keep whatever was published before, and try again next run.
      failed++;
      console.error(`  failed ${src.id} (${src.file}): ${err.message}`);
      return;
    }
  }
  // Keep the previous lookup; addPlaces() decides whether it's still valid.
  // Likewise for its map; addMaps() re-renders it if needed.
  byId.set(src.id, { ...describe(src, pixels), place: prev?.place, map: prev?.map });
});
console.log(`Encoded ${encoded}, unchanged ${sources.length - encoded - failed}${failed ? `, failed ${failed}` : ''}.`);

/** A photos.yaml entry you haven't filled in. */
const isStub = (entry = {}) => Object.values(entry).every((v) => v === '' || v == null);

// Photos imported before that aren't in this folder (or whose date or file name changed).
const present = new Set(sources.map((s) => s.id));
const missing = [...byId.values()].filter((p) => !present.has(p.id));
if (missing.length && !prune) {
  console.warn(`${missing.length} published photo(s) have no original in ${srcDir}; re-run with --prune to remove them:`);
  for (const p of missing) console.warn(`  ${p.id} (${p.source})`);
}
if (prune) {
  for (const p of missing) {
    byId.delete(p.id);
    await rm(new URL(`${p.id}/`, outRoot), { recursive: true, force: true });
    // Drop its YAML entry only if it's an untouched stub; keep anything you wrote.
    const untouched = isStub(edited.get(p.id));
    if (untouched) doc.delete(p.id);
    console.log(`  pruned ${p.id}${untouched ? '' : ' (kept its photos.yaml entry, which has your edits)'}`);
  }
}

const generated = [...byId.values()].sort((a, b) => (a.takenAt ?? '').localeCompare(b.takenAt ?? ''));
if (geocode) {
  const looked = await addPlaces(generated, edited);
  if (looked) console.log(`Looked up ${looked} place${looked === 1 ? '' : 's'} (data © OpenStreetMap contributors).`);
}
if (maps) {
  const rendered = await addMaps(generated, edited);
  if (rendered) console.log(`Rendered ${rendered} map${rendered === 1 ? '' : 's'} (© OpenFreeMap, OpenMapTiles, OpenStreetMap contributors).`);
}
await mkdir(new URL('src/data/', root), { recursive: true });
await writeFile(generatedPath, JSON.stringify(generated, null, 2) + '\n');

// Add stubs for new photos to the hand-edited YAML, keeping existing entries and comments.
// Stubs you haven't filled in pick up the title and caption from Photos.
let added = 0;
for (const { id, title, alt } of sources) {
  if (!byId.has(id)) continue; // failed to import
  if (!doc.has(id)) {
    const entry = doc.createNode({ title: title ?? '', alt: alt ?? '', city: '' });
    entry.flow = false;
    doc.set(id, entry);
    added++;
  } else if ((title || alt) && isStub(edited.get(id))) {
    const entry = doc.createNode({ title: '', alt: '', city: '', ...edited.get(id), ...(title && { title }), ...(alt && { alt }) });
    entry.flow = false;
    doc.set(id, entry);
  }
}
await writeFile(yamlPath, doc.toString());
console.log(`Done. ${added} new entr${added === 1 ? 'y' : 'ies'} in src/data/photos.yaml.`);
if (failed) process.exitCode = 1;
