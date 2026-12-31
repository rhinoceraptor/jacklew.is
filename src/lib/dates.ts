// Dates are formatted in UTC, so that the build machine's time zone never changes
// which day is shown. Post dates are parsed as midnight UTC, and photo times are
// converted with wallClock() in lib/photos.ts first.

/** "October 26, 2026" */
export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** "2026-10-26", for <time datetime>. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
