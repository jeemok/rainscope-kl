import type { NearbyEvidence } from './evidence';
import type { HourAgreement } from './models';
import { RAIN_LEVEL, type RadarReading } from './radar';
import { T } from './text';
import { fmtRange, fmtTime, MINUTE } from './time';

/** "later" is dry now with rain likely. "rain" is kept for rain at the moment. */
export type Tone = 'dry' | 'unsure' | 'later' | 'rain' | 'unknown';
export interface Verdict { tone: Tone; headline: string; detail: string }

/** How many hours ahead the headline speaks for. */
const HORIZON = 4;
/** Roughly how far a shower might travel in an hour, so models alone can't promise dry. */
const CLOSE_KM = 20;

const share = (h: HourAgreement) => h.wet / h.total;
const likely = (h: HourAgreement) => share(h) >= 0.6;
const unlikely = (h: HourAgreement) => share(h) <= 0.3;
const count = (h: HourAgreement) => T.models(h.wet, h.total);

function outlook(hours: HourAgreement[]): { kind: 'likely' | 'split' | 'dry'; hour: HourAgreement; last: HourAgreement } {
  const ahead = hours.slice(0, HORIZON);
  const last = ahead.at(-1)!;
  const wet = ahead.find(likely);
  if (wet) return { kind: 'likely', hour: wet, last };
  const split = ahead.filter((h) => !unlikely(h)).sort((a, b) => share(b) - share(a))[0];
  return split ? { kind: 'split', hour: split, last } : { kind: 'dry', hour: last, last };
}

/** A visitor's report older than this, compared with the radar picture, is about earlier weather. */
const REPORT_LAG = 15 * MINUTE;
/** An airport only speaks for its own surroundings, and only briefly. */
const AIRPORT_KM = 5;
const AIRPORT_LAG = 30 * MINUTE;

/**
 * What someone on the ground says about the moment of the radar picture.
 * Gauges are left out because they cover the past hour, and a dry airport
 * because a small shower can easily miss the runway.
 */
function witness(nearby: NearbyEvidence | null, moment: number): { raining: boolean; text: string } | null {
  const reports = (nearby?.reports ?? []).filter((r) => r.time >= moment - REPORT_LAG);
  const wet = reports.filter((r) => r.raining).length;
  const dry = reports.length - wet;
  if (wet !== dry) {
    const latest = Math.max(...reports.map((r) => r.time));
    return { raining: wet > dry, text: T.people(Math.max(wet, dry), wet > dry, fmtTime(latest)) };
  }
  const a = nearby?.airport;
  if (!a?.raining || a.km > AIRPORT_KM || Math.abs(a.time - moment) > AIRPORT_LAG) return null;
  return { raining: true, text: T.airportRain(T.airport(a.name), Math.max(1, Math.round(a.km)), fmtTime(a.time)) };
}

/** Turns the evidence into one plain answer. Radar speaks for now, models for later, and witnesses confirm or question the radar. */
export function decide(radar: RadarReading, hours: HourAgreement[] | null, now: number, nearby: NearbyEvidence | null = null): Verdict {
  const ahead = hours?.length ? outlook(hours) : null;
  const seenBy = witness(nearby, radar.status === 'ok' ? radar.time : now);
  const radarRain = radar.status === 'ok' && radar.overhead >= RAIN_LEVEL;
  if (seenBy?.raining && !radarRain) {
    const contrast = radar.status === 'ok' ? T.radarMisses : T.noRadarToCompare;
    const later = !ahead ? T.forecastFailed
      : ahead.kind === 'dry' ? T.fewModelsSoon
      : T.modelsShow(count(ahead.hour), fmtRange(ahead.hour.start, ahead.hour.end));
    return { tone: ahead?.kind === 'likely' ? 'rain' : 'unsure', headline: T.head.reported, detail: `${seenBy.text} ${contrast} ${later}` };
  }

  if (radar.status !== 'ok') {
    const why = T.radarProblem[radar.status];
    if (!ahead) return { tone: 'unknown', headline: T.head.unknown, detail: T.nothingLoaded(why) };
    const note = T.forecastOnly(why);
    const range = fmtRange(ahead.hour.start, ahead.hour.end);
    if (ahead.kind === 'likely') return { tone: 'later', headline: T.head.likely(range), detail: `${T.modelsThen(count(ahead.hour))} ${note}` };
    if (ahead.kind === 'split') return { tone: 'unsure', headline: T.head.might(range), detail: `${T.modelsThen(count(ahead.hour))} ${note}` };
    return { tone: 'dry', headline: T.head.probablyDry(fmtTime(ahead.last.end)), detail: `${T.fewModels} ${note}` };
  }

  const seen = fmtTime(radar.time);
  if (radar.overhead >= RAIN_LEVEL) {
    const clears = hours?.find((h) => h.start > now && unlikely(h));
    const next = !ahead ? T.forecastFailed
      : clears ? T.clearsFrom(fmtTime(clears.start))
      : T.noClearSpell;
    const shown = T.overhead(T.levels[radar.overhead]!, seen);
    if (seenBy && !seenBy.raining) return { tone: 'unsure', headline: T.head.doubtful, detail: `${shown} ${seenBy.text}` };
    // Radar alone is often wrong about rain reaching the ground, so only a witness earns the stronger claim.
    return { tone: 'rain', headline: seenBy ? T.head.raining : T.head.radarRain, detail: `${shown} ${seenBy ? seenBy.text + ' ' : ''}${next}` };
  }

  const near = radar.nearby;
  const nearText = near ? T.nearest(near.km, T.compass[near.direction]!, seen)
    : radar.partial ? T.partial(seen)
    : T.noneNear(seen);
  if (!ahead) {
    return { tone: 'unsure', headline: near && near.km <= CLOSE_KM ? T.head.dryNear(near.km) : T.head.dryNow, detail: `${nearText} ${T.cantLookAhead}` };
  }
  const range = fmtRange(ahead.hour.start, ahead.hour.end);
  const inProgress = ahead.hour.start <= now;
  if (ahead.kind === 'likely') {
    return { tone: 'later', headline: inProgress ? T.head.dryLikelySoon : T.head.dryLikely(range), detail: `${T.modelsShow(count(ahead.hour), range)} ${nearText}` };
  }
  if (near && near.km <= CLOSE_KM) {
    return { tone: 'unsure', headline: T.head.dryNear(near.km), detail: T.sawNear(T.levels[near.level]!, T.compass[near.direction]!, seen) };
  }
  if (ahead.kind === 'split') {
    return { tone: 'unsure', headline: inProgress ? T.head.dryMightSoon : T.head.dryMight(range), detail: `${T.modelsShow(count(ahead.hour), range)} ${nearText}` };
  }
  return { tone: 'dry', headline: T.head.dryUntil(fmtTime(ahead.last.end)), detail: `${T.fewModels} ${nearText}` };
}
