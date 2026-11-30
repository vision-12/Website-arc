/**
 * Converting between a wall-clock time in the school's time zone (what staff type into a
 * datetime-local input) and the UTC instant stored in the database (CLAUDE.md: store UTC, render in
 * site_settings.locale.timezone). Uses Intl only, so it works the same on the server and in browsers.
 */

/** Milliseconds the zone is ahead of UTC at `date` (Africa/Kampala: +3 h). */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const v = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** "2027-01-15T09:30" in `timeZone` → the UTC instant, or null if the input isn't a valid time. */
export function zonedLocalToUtc(local: string, timeZone: string): Date | null {
  const m = LOCAL.exec(local);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) return null;
  let utc = guess - zoneOffsetMs(new Date(guess), timeZone);
  // Across a daylight-saving change the offset at the result can differ; one correction settles it.
  const second = guess - zoneOffsetMs(new Date(utc), timeZone);
  if (second !== utc) utc = second;
  return new Date(utc);
}

/** A UTC instant → "2027-01-15T09:30" in `timeZone`, for a datetime-local input. */
export function utcToZonedLocal(instant: string | Date, timeZone: string): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  const shifted = new Date(date.getTime() + zoneOffsetMs(date, timeZone));
  return shifted.toISOString().slice(0, 16);
}

/** "15 Jan 2027, 9:30 am" in the school's zone, for admin labels. */
export function formatDateTime(instant: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone,
  }).format(typeof instant === 'string' ? new Date(instant) : instant);
}
