import { parse } from 'yaml';
import { z } from 'zod';
import generatedJson from '../data/photos.generated.json';
import editedSource from '../data/photos.yaml?raw';
import { formatDate as formatDay } from './dates';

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
 * The parts of a looked-up place that placeLabel() leaves out or abbreviates: "Michigan,
 * United States" for "Ann Arbor, MI", but just "Veneto" for "Venice, Italy".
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

/** Trims a string from photos.yaml, where a blank string means "not set". */
function blankToUndefined(s: string | undefined): string | undefined {
  return s?.trim() || undefined;
}

// What you wrote about each photo (src/data/photos.yaml).
const Edited = z.object({
  title: z.string().optional().transform(blankToUndefined),
  alt: z.string().optional().transform(blankToUndefined),
  city: z.string().optional().transform(blankToUndefined),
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
  const noEdits = Edited.parse({});

  const photos: Photo[] = [];
  for (const { id, width, height, widths, color, takenAt, camera, gps, place, map } of generated) {
    const edits = edited[id] ?? noEdits;
    if (edits.hidden) continue;

    const city = edits.city ?? placeLabel(place);
    photos.push({
      id,
      width,
      height,
      widths,
      color,
      takenAt,
      camera,
      title: edits.title,
      alt: edits.alt ?? edits.title ?? defaultAlt(takenAt, city),
      city,
      // The looked-up region might not match a city you set yourself.
      region: edits.city ? undefined : placeRegion(place),
      location: edits.location ?? gps,
      map: map ? { light: `/photos/${id}/map-light.webp`, dark: `/photos/${id}/map-dark.webp` } : undefined,
    });
  }
  return photos.sort((a, b) => (b.takenAt ?? '').localeCompare(a.takenAt ?? ''));
}

/** Alt text for a photo without any, e.g. "Photo in Ann Arbor, MI taken August 9, 2026". */
function defaultAlt(takenAt: string | undefined, city: string | undefined): string {
  let alt = 'Photo';
  if (city) alt += ` in ${city}`;
  if (takenAt) alt += ` taken ${formatDate(takenAt)}`;
  return alt;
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
  for (const { city } of getPhotos()) {
    if (city) counts.set(city, (counts.get(city) ?? 0) + 1);
  }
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

/**
 * The local date and time of a capture time, as if it were in UTC. Formatting the result
 * in UTC shows the time where the photo was taken, whatever the build machine's time zone.
 */
function wallClock(takenAt: string): Date {
  const [, year, month, day, hour, minute] = takenAt
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)!
    .map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute));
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
  const match = takenAt.match(/([+-])(\d{2}):(\d{2})$/);
  if (!match) return undefined;
  const [, sign, hours, minutes] = match;
  const displaySign = sign === '-' ? '−' : '+'; // a real minus sign, not a hyphen
  const displayMinutes = minutes === '00' ? '' : `:${minutes}`;
  return `UTC${displaySign}${Number(hours)}${displayMinutes}`;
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

/** A labelled camera setting, e.g. { label: 'Aperture', value: 'f/5.6' }. */
export interface ExposureSetting {
  label: string;
  value: string;
  note?: string;
}

/** The exposure settings recorded by the camera, in the order they're shown. */
export function exposureSettings(camera: Photo['camera']): ExposureSetting[] {
  const settings: ExposureSetting[] = [];
  if (camera.focalLength) {
    // Full-frame cameras report the same focal length twice, so only show the 35mm
    // equivalent when it's different.
    const showEquivalent = camera.focalLength35mm && Math.abs(camera.focalLength35mm - camera.focalLength) > 1;
    settings.push({
      label: 'Focal length',
      value: `${Number(camera.focalLength.toFixed(1))}mm`,
      note: showEquivalent ? `${camera.focalLength35mm}mm equiv.` : undefined,
    });
  }
  if (camera.aperture) settings.push({ label: 'Aperture', value: `f/${camera.aperture}` });
  if (camera.exposureTime) settings.push({ label: 'Shutter', value: formatShutter(camera.exposureTime) });
  if (camera.iso) settings.push({ label: 'ISO', value: String(camera.iso) });
  return settings;
}
