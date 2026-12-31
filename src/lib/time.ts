import { T } from './text';

/** Everything is shown in Malaysian time, whatever the viewer's own timezone. */
const TZ = 'Asia/Kuala_Lumpur';
export const HOUR = 3_600_000;
export const MINUTE = 60_000;

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ });
const day = (ms: number) => new Intl.DateTimeFormat(T.locale, { day: 'numeric', month: 'short', timeZone: TZ }).format(ms);

function parts(ms: number): { h: number; m: number } {
  const [h = 0, m = 0] = clock.format(ms).split(':').map(Number);
  return { h, m };
}

/** "3 pm", "3:10 pm", "midnight", "noon", or "3 petang" in Malay */
export function fmtTime(ms: number): string {
  const { h, m } = parts(ms);
  return T.clock(h, m);
}

/** Compact axis label: "3pm" */
export const fmtHour = (ms: number): string => T.hour(parts(ms).h);

export function fmtRange(start: number, end: number): string {
  const a = fmtTime(start);
  const b = fmtTime(end);
  const half = (time: string) => time.slice(time.indexOf(' '));
  return a.includes(' ') && half(a) === half(b) ? `${a.slice(0, a.indexOf(' '))}–${b}` : `${a}–${b}`;
}

/** Adds the date when it isn't today in Malaysia. */
export function fmtWhen(ms: number, now: number): string {
  const { h, m } = parts(ms);
  if (!h && !m && ms > now && ms - now < 24 * HOUR) return T.tonight;
  return day(ms) === day(now) ? fmtTime(ms) : `${fmtTime(ms)}, ${day(ms)}`;
}

/** data.gov.my timestamps are Malaysian local time with no offset. */
export function parseMyt(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}+08:00`);
  return Number.isNaN(ms) ? null : ms;
}
