// The parts of java.time that android/core uses, on plain numbers and the IANA zone database the runtime already has
// (Intl), so they work the same in the page, the Worker and vitest.
//
// Instant keeps whole nanoseconds, as Java's does, rather than being cut to JavaScript's milliseconds: a session is
// identified by its start time when two logs are merged (Backup.mergeSessions), so a start time read and written back
// must come out exactly as it went in.

export interface Instant {
  readonly epochSecond: number;
  /** 0..999,999,999 */
  readonly nano: number;
}

const INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2}(?::\d{2})?)$/;

/** Instant.parse: ISO-8601 in UTC (or with an offset), seconds required, up to nine fraction digits. Throws otherwise. */
export function parseInstant(text: string): Instant {
  const m = INSTANT.exec(text);
  if (!m) throw new Error(`Not an instant: "${text}"`);
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || h > 23 || mi > 59 || s > 59) {
    throw new Error(`Not an instant: "${text}"`);
  }
  const nano = m[7] ? Number(m[7].padEnd(9, '0')) : 0;
  let offset = 0;
  const z = m[8]!;
  if (z !== 'Z') {
    const [oh, om, os = 0] = z.slice(1).split(':').map(Number) as [number, number, number?];
    offset = (z[0] === '-' ? -1 : 1) * (oh * 3600 + om * 60 + os);
  }
  const epochSecond = epochDayOf(y, mo, d) * 86400 + h * 3600 + mi * 60 + s - offset;
  return { epochSecond, nano };
}

/** Instant.toString: seconds always, the fraction in groups of three digits only as far as needed. */
export function formatInstant(i: Instant): string {
  const day = Math.floor(i.epochSecond / 86400);
  const secs = i.epochSecond - day * 86400;
  const { year, month, day: dom } = dateOfEpochDay(day);
  let out =
    `${pad(year, 4)}-${pad(month, 2)}-${pad(dom, 2)}T` +
    `${pad(Math.floor(secs / 3600), 2)}:${pad(Math.floor(secs / 60) % 60, 2)}:${pad(secs % 60, 2)}`;
  if (i.nano > 0) {
    if (i.nano % 1_000_000 === 0) out += '.' + pad(i.nano / 1_000_000, 3);
    else if (i.nano % 1000 === 0) out += '.' + pad(i.nano / 1000, 6);
    else out += '.' + pad(i.nano, 9);
  }
  return out + 'Z';
}

export function instantOfEpochMilli(ms: number): Instant {
  const epochSecond = Math.floor(ms / 1000);
  return { epochSecond, nano: (ms - epochSecond * 1000) * 1_000_000 };
}

export function toEpochMilli(i: Instant): number {
  return i.epochSecond * 1000 + Math.floor(i.nano / 1_000_000);
}

export function compareInstants(a: Instant, b: Instant): number {
  return a.epochSecond - b.epochSecond || a.nano - b.nano;
}

export function instantsEqual(a: Instant, b: Instant): boolean {
  return a.epochSecond === b.epochSecond && a.nano === b.nano;
}

// --- LocalDate: an ISO string, "2026-11-04", so it sorts, compares and keys a Map as it is ---------------------------

export type LocalDate = string;

export function localDate(year: number, month: number, day: number): LocalDate {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Days since 1970-01-01, as LocalDate.toEpochDay. */
export function toEpochDay(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return epochDayOf(y, m, d);
}

export function ofEpochDay(epochDay: number): LocalDate {
  const { year, month, day } = dateOfEpochDay(epochDay);
  return localDate(year, month, day);
}

export function plusDays(date: LocalDate, days: number): LocalDate {
  return ofEpochDay(toEpochDay(date) + days);
}

/** ISO day of week, as java.time.DayOfWeek: 1 Monday .. 7 Sunday. */
export function dayOfWeek(date: LocalDate): number {
  // 1970-01-01 was a Thursday (4)
  return ((((toEpochDay(date) + 3) % 7) + 7) % 7) + 1;
}

export const SUNDAY = 7;

// --- LocalTime -------------------------------------------------------------------------------------------------------

export interface LocalTime {
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly nano: number;
}

export function localTime(hour: number, minute: number, second = 0, nano = 0): LocalTime {
  return { hour, minute, second, nano };
}

export function compareLocalTimes(a: LocalTime, b: LocalTime): number {
  return a.hour - b.hour || a.minute - b.minute || a.second - b.second || a.nano - b.nano;
}

// --- Zones -----------------------------------------------------------------------------------------------------------

export interface LocalDateTime {
  readonly date: LocalDate;
  readonly time: LocalTime;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      era: 'short',
    });
    formatters.set(zone, f);
  }
  return f;
}

/** The zone's offset from UTC at [epochSecond], in seconds. Throws for a zone the runtime does not know. */
export function offsetSeconds(zone: string, epochSecond: number): number {
  const parts: Record<string, string> = {};
  for (const p of formatter(zone).formatToParts(new Date(epochSecond * 1000))) parts[p.type] = p.value;
  let year = Number(parts.year);
  if (parts.era === 'BC' || parts.era === 'B') year = 1 - year;
  const local =
    epochDayOf(year, Number(parts.month), Number(parts.day)) * 86400 +
    Number(parts.hour) * 3600 +
    Number(parts.minute) * 60 +
    Number(parts.second);
  return local - epochSecond;
}

/** instant.atZone(zone).toLocalDateTime() */
export function toLocalDateTime(i: Instant, zone: string): LocalDateTime {
  const local = i.epochSecond + offsetSeconds(zone, i.epochSecond);
  const day = Math.floor(local / 86400);
  const secs = local - day * 86400;
  return {
    date: ofEpochDay(day),
    time: localTime(Math.floor(secs / 3600), Math.floor(secs / 60) % 60, secs % 60, i.nano),
  };
}

/**
 * localDateTime.atZone(zone).toInstant(), with java.time's rules for the hour that clocks skip or repeat: a time in
 * a gap is moved later by the gap's length, and a time in an overlap takes the earlier of its two instants.
 */
export function atZone(dt: LocalDateTime, zone: string): Instant {
  const local = toEpochDay(dt.date) * 86400 + dt.time.hour * 3600 + dt.time.minute * 60 + dt.time.second;
  const before = offsetSeconds(zone, local - 86400);
  const after = offsetSeconds(zone, local + 86400);
  const valid = [...new Set([before, after, offsetSeconds(zone, local)])]
    .map((o) => local - o)
    .filter((t) => offsetSeconds(zone, t) === local - t)
    .sort((a, b) => a - b);
  // No valid offset: a gap. Moving the time later by the gap and using the offset after it lands on local - before.
  const epochSecond = valid.length ? valid[0]! : local - before;
  return { epochSecond, nano: dt.time.nano };
}

// --- Calendar arithmetic (proleptic Gregorian, as java.time) ----------------------------------------------------------

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}

/** Days from 1970-01-01 (Howard Hinnant's days_from_civil). */
function epochDayOf(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function dateOfEpochDay(z: number): { year: number; month: number; day: number } {
  const zz = z + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}
