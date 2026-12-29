// Dates are formatted in UTC: post dates are calendar days, and photo times are
// converted to UTC-labelled wall-clock times first (see lib/photos.ts), so the
// build machine's time zone never shifts them.

/** "October 26, 2026" */
export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** "2026-10-26", for <time datetime>. */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
