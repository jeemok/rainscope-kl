import type { HourAgreement } from './models';
import { LEVELS, RAIN_LEVEL, type RadarReading } from './radar';
import { fmtRange, fmtTime } from './time';

export type Tone = 'dry' | 'unsure' | 'rain' | 'unknown';
export interface Verdict { tone: Tone; headline: string; detail: string }

/** How many hours ahead the headline speaks for. */
const HORIZON = 4;
/** Roughly how far a shower might travel in an hour, so models alone can't promise dry. */
const CLOSE_KM = 20;

const share = (h: HourAgreement) => h.wet / h.total;
const likely = (h: HourAgreement) => share(h) >= 0.6;
const unlikely = (h: HourAgreement) => share(h) <= 0.3;
const count = (h: HourAgreement) => `${h.wet} of ${h.total} forecast models`;

function outlook(hours: HourAgreement[]): { kind: 'likely' | 'split' | 'dry'; hour: HourAgreement; last: HourAgreement } {
  const ahead = hours.slice(0, HORIZON);
  const last = ahead.at(-1)!;
  const wet = ahead.find(likely);
  if (wet) return { kind: 'likely', hour: wet, last };
  const split = ahead.filter((h) => !unlikely(h)).sort((a, b) => share(b) - share(a))[0];
  return split ? { kind: 'split', hour: split, last } : { kind: 'dry', hour: last, last };
}

/** Turns the evidence into one plain answer. Radar speaks for now, models for later. */
export function decide(radar: RadarReading, hours: HourAgreement[] | null, now: number): Verdict {
  const ahead = hours?.length ? outlook(hours) : null;

  if (radar.status !== 'ok') {
    const why = {
      stale: 'The latest radar picture is too old to use',
      'no-coverage': 'Radar doesn’t reach this spot',
      error: 'Radar didn’t load',
    }[radar.status];
    if (!ahead) return { tone: 'unknown', headline: 'Can’t tell right now', detail: `${why}, and the forecast didn’t load. Check your connection and try again.` };
    const note = `${why}, so this is forecast only.`;
    const range = fmtRange(ahead.hour.start, ahead.hour.end);
    if (ahead.kind === 'likely') return { tone: 'rain', headline: `Rain likely ${range}`, detail: `${count(ahead.hour)} show rain then. ${note}` };
    if (ahead.kind === 'split') return { tone: 'unsure', headline: `Might rain ${range}`, detail: `${count(ahead.hour)} show rain then. ${note}` };
    return { tone: 'dry', headline: `Probably dry until ${fmtTime(ahead.last.end)}`, detail: `Few or no forecast models show rain. ${note}` };
  }

  const seen = fmtTime(radar.time);
  if (radar.overhead >= RAIN_LEVEL) {
    const clears = hours?.find((h) => h.start > now && unlikely(h));
    const next = !ahead ? 'The forecast didn’t load.'
      : clears ? `Most models are dry from ${fmtTime(clears.start)}, though showers can stop sooner.`
      : 'Models don’t show a clear dry spell in the next few hours.';
    return { tone: 'rain', headline: 'It’s raining here now', detail: `Radar showed ${LEVELS[radar.overhead]} rain overhead at ${seen}. ${next}` };
  }

  const near = radar.nearby;
  const nearText = near ? `The nearest rain at ${seen} was ${near.km} km to the ${near.direction}.`
    : radar.partial ? `No rain seen nearby at ${seen}, but radar doesn’t cover the whole area.`
    : `No rain within 40 km at ${seen}.`;
  if (!ahead) {
    return { tone: 'unsure', headline: near && near.km <= CLOSE_KM ? `Dry here, but rain is ${near.km} km away` : 'Dry here now', detail: `${nearText} The forecast didn’t load, so we can’t look ahead.` };
  }
  const range = fmtRange(ahead.hour.start, ahead.hour.end);
  const inProgress = ahead.hour.start <= now;
  if (ahead.kind === 'likely') {
    return { tone: 'rain', headline: inProgress ? 'Dry now, rain likely soon' : `Dry now, rain likely ${range}`, detail: `${count(ahead.hour)} show rain ${range}. ${nearText}` };
  }
  if (near && near.km <= CLOSE_KM) {
    return { tone: 'unsure', headline: `Dry here, but rain is ${near.km} km away`, detail: `Radar saw ${LEVELS[near.level]} rain to the ${near.direction} at ${seen}. We can’t say whether it’s heading your way.` };
  }
  if (ahead.kind === 'split') {
    return { tone: 'unsure', headline: inProgress ? 'Dry now, might rain soon' : `Dry now, might rain ${range}`, detail: `${count(ahead.hour)} show rain ${range}. ${nearText}` };
  }
  return { tone: 'dry', headline: `Dry now, likely until ${fmtTime(ahead.last.end)}`, detail: `Few or no forecast models show rain. ${nearText}` };
}
