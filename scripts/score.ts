/**
 * Compares the site's radar reading with rain gauges, and appends one line of
 * counts to a log. Run hourly, because radar history only goes back two hours.
 * Counts are kept apart on purpose: most hours are dry, so a single accuracy
 * percentage would look excellent whatever the radar did.
 *
 * Usage: npm run score -- <helper address> <log file>
 */
import { appendFileSync } from 'node:fs';
import { GAUGE_WET_MM, freshGauges, type Evidence } from '../src/lib/evidence';
import { fetchRadarIndex, RAIN_LEVEL, readRadar } from '../src/lib/radar';

const [helper, log] = process.argv.slice(2);
if (!helper || !log) throw new Error('Usage: score <helper address> <log file>');
const evidence: Evidence = await (await fetch(`${helper.replace(/\/$/, '')}/data`)).json();
const gauges = freshGauges(evidence, Date.now());
if (!gauges.length) {
  console.log('No current gauge readings, so there is nothing to score.');
  process.exit(0);
}
const index = await fetchRadarIndex();
const tally = { at: new Date().toISOString(), gauges: 0, hits: 0, misses: 0, falseAlarms: 0, bothDry: 0, heavyHits: 0, heavyMisses: 0 };
for (let i = 0; i < gauges.length; i += 20)
  await Promise.all(gauges.slice(i, i + 20).map(async (g) => {
    const radar = await readRadar(index, g.lat, g.lon).catch(() => null);
    if (radar?.status !== 'ok') return;
    const levels = radar.history.filter((h) => h.level !== null && h.time > g.time - 3_600_000 && h.time <= g.time).map((h) => h.level!);
    if (levels.length < 4) return;
    const seen = Math.max(...levels) >= RAIN_LEVEL;
    const wet = g.mm >= GAUGE_WET_MM;
    tally.gauges++;
    tally[wet ? (seen ? 'hits' : 'misses') : seen ? 'falseAlarms' : 'bothDry']++;
    if (g.mm >= 2) tally[seen ? 'heavyHits' : 'heavyMisses']++;
  }));
appendFileSync(log, JSON.stringify(tally) + '\n');
console.log(tally);
