/** Everything is shown in Malaysian time, whatever the viewer's own timezone. */
const TZ = 'Asia/Kuala_Lumpur';
export const HOUR = 3_600_000;
export const MINUTE = 60_000;

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TZ });
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: TZ });

function parts(ms: number): { h: number; m: number } {
  const [h = 0, m = 0] = clock.format(ms).split(':').map(Number);
  return { h, m };
}

/** "3 pm", "3:10 pm", "midnight", "noon" */
export function fmtTime(ms: number): string {
  const { h, m } = parts(ms);
  if (m === 0 && h === 0) return 'midnight';
  if (m === 0 && h === 12) return 'noon';
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** Compact axis label: "3pm" */
export function fmtHour(ms: number): string {
  const { h } = parts(ms);
  return `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
}

export function fmtRange(start: number, end: number): string {
  const a = fmtTime(start);
  const b = fmtTime(end);
  const suffix = a.slice(-3);
  return b.endsWith(suffix) && /^ [ap]m$/.test(suffix) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

/** Adds the date when it isn't today in Malaysia. */
export function fmtWhen(ms: number, now: number): string {
  if (fmtTime(ms) === 'midnight' && ms > now && ms - now < 24 * HOUR) return 'midnight tonight';
  return day.format(ms) === day.format(now) ? fmtTime(ms) : `${fmtTime(ms)}, ${day.format(ms)}`;
}

/** data.gov.my timestamps are Malaysian local time with no offset. */
export function parseMyt(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(value) ? value : `${value}+08:00`);
  return Number.isNaN(ms) ? null : ms;
}
