import type { NearbyEvidence } from './evidence';
import type { HourAgreement } from './models';
import { LEVELS, RAIN_LEVEL, type RadarReading } from './radar';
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
const count = (h: HourAgreement) => `${h.wet} of ${h.total} forecast models`;

function outlook(hours: HourAgreement[]): { kind: 'likely' | 'split' | 'dry'; hour: HourAgreement; last: HourAgreement } {
  const ahead = hours.slice(0, HORIZON);
  const last = ahead.at(-1)!;
  const wet = ahead.find(likely);
  if (wet) return { kind: 'likely', hour: wet, last };
  const split = ahead.filter((h) => !unlikely(h)).sort((a, b) => share(b) - share(a))[0];
  return split ? { kind: 'split', hour: split, last } : { kind: 'dry', hour: last, last };
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'} nearby`;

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
    return { raining: wet > dry, text: `${people(Math.max(wet, dry))} reported ${wet > dry ? 'rain' : 'no rain'}, latest at ${fmtTime(latest)}.` };
  }
  const a = nearby?.airport;
  if (!a?.raining || a.km > AIRPORT_KM || Math.abs(a.time - moment) > AIRPORT_LAG) return null;
  return { raining: true, text: `${a.name}, ${Math.max(1, Math.round(a.km))} km away, reported rain at ${fmtTime(a.time)}.` };
}

/** Turns the evidence into one plain answer. Radar speaks for now, models for later, and witnesses confirm or question the radar. */
export function decide(radar: RadarReading, hours: HourAgreement[] | null, now: number, nearby: NearbyEvidence | null = null): Verdict {
  const ahead = hours?.length ? outlook(hours) : null;
  const seenBy = witness(nearby, radar.status === 'ok' ? radar.time : now);
  const radarRain = radar.status === 'ok' && radar.overhead >= RAIN_LEVEL;
  if (seenBy?.raining && !radarRain) {
    const contrast = radar.status === 'ok' ? 'Radar doesn’t show it, and it can miss small showers.' : 'There’s no radar reading to compare it with.';
    const later = !ahead ? 'The forecast didn’t load.'
      : ahead.kind === 'dry' ? 'Few or no forecast models show rain in the next few hours.'
      : `${count(ahead.hour)} show rain ${fmtRange(ahead.hour.start, ahead.hour.end)}.`;
    return { tone: ahead?.kind === 'likely' ? 'rain' : 'unsure', headline: 'Rain reported near here', detail: `${seenBy.text} ${contrast} ${later}` };
  }

  if (radar.status !== 'ok') {
    const why = {
      stale: 'The latest radar picture is too old to use',
      'no-coverage': 'Radar doesn’t reach this spot',
      error: 'Radar didn’t load',
    }[radar.status];
    if (!ahead) return { tone: 'unknown', headline: 'Can’t tell right now', detail: `${why}, and the forecast didn’t load. Check your connection and try again.` };
    const note = `${why}, so this is forecast only.`;
    const range = fmtRange(ahead.hour.start, ahead.hour.end);
    if (ahead.kind === 'likely') return { tone: 'later', headline: `Rain likely ${range}`, detail: `${count(ahead.hour)} show rain then. ${note}` };
    if (ahead.kind === 'split') return { tone: 'unsure', headline: `Might rain ${range}`, detail: `${count(ahead.hour)} show rain then. ${note}` };
    return { tone: 'dry', headline: `Probably dry until ${fmtTime(ahead.last.end)}`, detail: `Few or no forecast models show rain. ${note}` };
  }

  const seen = fmtTime(radar.time);
  if (radar.overhead >= RAIN_LEVEL) {
    const clears = hours?.find((h) => h.start > now && unlikely(h));
    const next = !ahead ? 'The forecast didn’t load.'
      : clears ? `Most models are dry from ${fmtTime(clears.start)}, though showers can stop sooner.`
      : 'Models don’t show a clear dry spell in the next few hours.';
    const shown = `Radar showed ${LEVELS[radar.overhead]} rain overhead at ${seen}.`;
    if (seenBy && !seenBy.raining) return { tone: 'unsure', headline: 'Radar shows rain, but it may be dry', detail: `${shown} ${seenBy.text}` };
    // Radar alone is often wrong about rain reaching the ground, so only a witness earns the stronger claim.
    return { tone: 'rain', headline: seenBy ? 'It’s raining here now' : 'Radar shows rain here', detail: `${shown} ${seenBy ? seenBy.text + ' ' : ''}${next}` };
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
    return { tone: 'later', headline: inProgress ? 'Dry now, rain likely soon' : `Dry now, rain likely ${range}`, detail: `${count(ahead.hour)} show rain ${range}. ${nearText}` };
  }
  if (near && near.km <= CLOSE_KM) {
    return { tone: 'unsure', headline: `Dry here, but rain is ${near.km} km away`, detail: `Radar saw ${LEVELS[near.level]} rain to the ${near.direction} at ${seen}. We can’t say whether it’s heading your way.` };
  }
  if (ahead.kind === 'split') {
    return { tone: 'unsure', headline: inProgress ? 'Dry now, might rain soon' : `Dry now, might rain ${range}`, detail: `${count(ahead.hour)} show rain ${range}. ${nearText}` };
  }
  return { tone: 'dry', headline: `Dry now, likely until ${fmtTime(ahead.last.end)}`, detail: `Few or no forecast models show rain. ${nearText}` };
}
