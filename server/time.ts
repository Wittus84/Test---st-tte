/** Everything "today" in the app means today in Denmark, whatever the server's own time zone. */
export const TZ = 'Europe/Copenhagen';

const dateFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** YYYY-MM-DD in Danish time. */
export function localDate(d: Date = new Date()): string {
  return dateFmt.format(d);
}

/** HH:MM in Danish time. */
export function localTime(d: Date = new Date()): string {
  return timeFmt.format(d);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The UTC instant of HH:MM on a Danish calendar date (handles summer time). */
export function zonedInstant(date: string, time: string): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  // Offset of Denmark at that moment, found by formatting the guess back in the zone.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(guess);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}
