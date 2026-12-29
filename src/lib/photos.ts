import { parse } from 'yaml';
import { formatDate as formatDay } from './dates';
import { z } from 'zod';
import generatedJson from '../data/photos.generated.json';
import editedSource from '../data/photos.yaml?raw';

// What the import script read from each file (src/data/photos.generated.json).
const Generated = z.object({
  id: z.string(),
  source: z.string(),
  width: z.number(),
  height: z.number(),
  widths: z.array(z.number()).min(1),
  color: z.string(),
  takenAt: z.string().optional(),
  camera: z.object({
    make: z.string().optional(),
    model: z.string().optional(),
    lens: z.string().optional(),
    focalLength: z.number().optional(),
    focalLength35mm: z.number().optional(),
    aperture: z.number().optional(),
    exposureTime: z.number().optional(),
    iso: z.number().optional(),
  }),
  gps: z.object({ lat: z.number(), lon: z.number() }).optional(),
  /** Looked up by the import script from the photo's location. */
  place: z
    .object({
      city: z.string().optional(),
      state: z.string().optional(),
      stateCode: z.string().optional(),
      country: z.string().optional(),
      countryCode: z.string().optional(),
    })
    .optional(),
  /** Set once the import script has rendered map images of the photo's location. */
  map: z.string().optional(),
});

type Place = NonNullable<z.infer<typeof Generated>['place']>;

/**
 * The rest of a looked-up place, shown under the city tag: "Michigan, United States"
 * under "Ann Arbor, MI", but just "Veneto" under "Venice, Italy".
 */
function placeRegion(place: Place | undefined): string | undefined {
  if (!place) return undefined;
  const country = place.countryCode === 'US' ? place.country : undefined;
  return [place.state, country].filter(Boolean).join(', ') || undefined;
}

/** Tag for a looked-up place: "Ann Arbor, MI" in the US, "Paris, France" elsewhere. */
function placeLabel(place: Place | undefined): string | undefined {
  if (!place?.city) return undefined;
  const region = place.countryCode === 'US' ? (place.stateCode ?? place.state) : place.country;
  return region ? `${place.city}, ${region}` : place.city;
}

// What you wrote about each photo (src/data/photos.yaml). Blank strings mean "not set".
const blank = (s: string | undefined) => (s?.trim() ? s.trim() : undefined);
const Edited = z.object({
  title: z.string().optional().transform(blank),
  alt: z.string().optional().transform(blank),
  city: z.string().optional().transform(blank),
  location: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) }).optional(),
  hidden: z.boolean().default(false),
});

export interface Photo {
  id: string;
  width: number;
  height: number;
  widths: number[];
  color: string;
  /** Local capture time with UTC offset, e.g. 2026-08-09T02:11:45-04:00 */
  takenAt?: string;
  camera: z.infer<typeof Generated>['camera'];
  title?: string;
  alt: string;
  /** Your `city`, else the looked-up place's label. Photos are grouped by this. */
  city?: string;
  /** State and country, for display alongside the city. */
  region?: string;
  /** Your override if set, else the camera's GPS. */
  location?: { lat: number; lon: number };
  /** Map images centred on `location`, one per theme. */
  map?: { light: string; dark: string };
}

function load(): Photo[] {
  const generated = z.array(Generated).parse(generatedJson);
  // A bare `id:` line in the YAML parses as null; treat it like an empty entry.
  const edited = z.record(z.string(), Edited.nullable()).parse(parse(editedSource) ?? {});
  const none = Edited.parse({});

  return generated
    .map((g) => ({ g, e: edited[g.id] ?? none }))
    .filter(({ e }) => !e.hidden)
    .map(({ g, e }) => ({
      id: g.id,
      width: g.width,
      height: g.height,
      widths: g.widths,
      color: g.color,
      takenAt: g.takenAt,
      camera: g.camera,
      title: e.title,
      alt: e.alt ?? e.title ?? defaultAlt(g.takenAt, e.city ?? placeLabel(g.place)),
      city: e.city ?? placeLabel(g.place),
      region: e.city ? undefined : placeRegion(g.place),
      location: e.location ?? g.gps,
      map: g.map ? { light: `/photos/${g.id}/map-light.webp`, dark: `/photos/${g.id}/map-dark.webp` } : undefined,
    }))
    .sort((a, b) => (b.takenAt ?? '').localeCompare(a.takenAt ?? ''));
}

function defaultAlt(takenAt: string | undefined, city: string | undefined): string {
  const when = takenAt ? ` taken ${formatDate(takenAt)}` : '';
  return `Photo${city ? ` in ${city}` : ''}${when}`;
}

let cache: Photo[] | undefined;
/** Visible photos, newest first. */
export function getPhotos(): Photo[] {
  return (cache ??= load());
}

export function photoPath(photo: Photo): string {
  return `/photos/${photo.id}/`;
}

export function citySlug(city: string): string {
  return city
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // drop accents left by NFD: "Montréal" -> "montreal"
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function cityPath(city: string): string {
  return `/photos/city/${citySlug(city)}/`;
}

/** Cities with their photo counts, most photos first. */
export function getCities(): { city: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of getPhotos()) if (p.city) counts.set(p.city, (counts.get(p.city) ?? 0) + 1);
  return [...counts]
    .map(([city, count]) => ({ city, count }))
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city));
}

// Image URLs ---------------------------------------------------------------

export function srcset(photo: Photo): string {
  return photo.widths.map((w) => `${imageUrl(photo, w)} ${w}w`).join(', ');
}

export function imageUrl(photo: Photo, width: number): string {
  return `/photos/${photo.id}/${width}.avif`;
}

export function fallbackUrl(photo: Photo): string {
  return `/photos/${photo.id}/960.jpg`;
}

/** Smallest generated width at least `min` px wide (or the largest available). */
export function widthAtLeast(photo: Photo, min: number): number {
  return photo.widths.find((w) => w >= min) ?? photo.widths.at(-1)!;
}

// Formatting ---------------------------------------------------------------

/** Wall-clock parts of an ISO time, ignoring the viewer's time zone. */
function wallClock(takenAt: string) {
  const [, y, mo, d, h, mi] = takenAt.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!.map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h, mi));
}

export function formatDate(takenAt: string): string {
  return formatDay(wallClock(takenAt));
}

/** Time as it was where the photo was taken, e.g. "2:11 AM". */
export function formatTime(takenAt: string): string {
  return wallClock(takenAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

/** "UTC−4" from the capture time's offset, if it has one. */
export function formatOffset(takenAt: string): string | undefined {
  const m = takenAt.match(/([+-])(\d{2}):(\d{2})$/);
  if (!m) return undefined;
  const [, sign, hh, mm] = m;
  return `UTC${sign === '-' ? '−' : '+'}${Number(hh)}${mm === '00' ? '' : `:${mm}`}`;
}

export function formatShutter(seconds: number): string {
  if (seconds >= 1) return `${Number(seconds.toFixed(1))}s`;
  return `1/${Math.round(1 / seconds)}s`;
}

export function cameraName(camera: Photo['camera']): string | undefined {
  const { make, model } = camera;
  if (!model) return make;
  // Models usually repeat the brand ("Canon EOS 80D", "NIKON Z f"); don't print it twice.
  const brand = make?.split(' ')[0];
  if (!brand || model.toLowerCase().startsWith(brand.toLowerCase())) return titleBrand(model);
  return `${titleBrand(brand)} ${model}`;
}

/** "NIKON Z f" -> "Nikon Z f" */
function titleBrand(name: string): string {
  return name.replace(/^([A-Z])([A-Z]+)\b/, (_, a: string, b: string) => a + b.toLowerCase());
}

/** Exposure settings as labelled values, e.g. { label: 'Aperture', value: 'f/5.6' }. */
export function exposureSettings(camera: Photo['camera']): { label: string; value: string; note?: string }[] {
  const settings: { label: string; value: string; note?: string }[] = [];
  if (camera.focalLength) {
    const equiv = camera.focalLength35mm && Math.abs(camera.focalLength35mm - camera.focalLength) > 1;
    settings.push({
      label: 'Focal length',
      value: `${Number(camera.focalLength.toFixed(1))}mm`,
      note: equiv ? `${camera.focalLength35mm}mm equiv.` : undefined,
    });
  }
  if (camera.aperture) settings.push({ label: 'Aperture', value: `f/${camera.aperture}` });
  if (camera.exposureTime) settings.push({ label: 'Shutter', value: formatShutter(camera.exposureTime) });
  if (camera.iso) settings.push({ label: 'ISO', value: String(camera.iso) });
  return settings;
}
