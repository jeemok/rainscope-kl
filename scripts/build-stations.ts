/**
 * Rebuilds helper/stations.json. The JPS rainfall pages have live readings but
 * no coordinates. data.gov.my has the coordinates, though its readings stopped
 * in February 2024. This matches them, and leaves out anything ambiguous.
 *
 * Usage: npm run stations
 */
import { writeFileSync } from 'node:fs';
import { parseRainTable } from '../helper/parse.ts';
import { rainUrl, STATES, UA } from '../helper/sources.ts';

interface Station { station_id: string; station_code?: string; station_name: string; state: string; district: string; latitude: number; longitude: number }

const OPEN_DATA_STATE: Record<string, RegExp> = {
  PLS: /PERLIS/, KDH: /KEDAH/, PNG: /PINANG/, PRK: /PERAK/, SEL: /SELANGOR/, WLH: /KUALA LUMPUR|SELANGOR|PAHANG/, PTJ: /PUTRAJAYA/, NSN: /SEMBILAN/,
  MLK: /MELAKA/, JHR: /JOHOR/, PHG: /PAHANG/, TRG: /TERENGGANU/, KEL: /KELANTAN/, SRK: /SARAWAK/, SAB: /SABAH/, WLP: /LABUAN/,
};
const bare = (s = '') => s.replace(/^_+|_+$/g, '');
/** "Sg. Muar di Jeti Kg. Tekam (F2)" and "Jeti Kg. Tekam" are the same station. */
const names = (s: string) => {
  const clean = s.toLowerCase().replace(/\(.*?\)/g, ' ');
  return [clean, clean.split(/\bdi\b/).at(-1)!].map((n) => n.replace(/[^a-z0-9]/g, '')).filter((n) => n.length > 3);
};
const sameName = (a: string, b: string) => names(a).some((x) => names(b).includes(x));

/** "Bentong (WPKL)" and "Bentong" are the same district. */
const sameDistrict = (a = '', b = '') => {
  const [x, y] = [a, b].map((d) => d.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z]/g, ''));
  return !!x && !!y && (x.includes(y) || y.includes(x));
};

const open: Station[] = (await (await fetch('https://api.data.gov.my/flood-warning/?limit=5000', { headers: { 'user-agent': UA } })).json());
const valid = open.filter((s) => s.latitude > 0.8 && s.latitude < 7.6 && s.longitude > 99.5 && s.longitude < 119.6);
const out: Record<string, [number, number]> = {};
let total = 0;
for (const state of STATES) {
  const rows = parseRainTable(await (await fetch(rainUrl(state), { headers: { 'user-agent': UA } })).text());
  const here = valid.filter((s) => OPEN_DATA_STATE[state]!.test(s.state));
  const repeated = new Set(rows.map((r) => r.code).filter((c, i, all) => all.indexOf(c) !== i));
  let matched = 0;
  for (const row of rows) {
    if (repeated.has(row.code)) continue;
    const byName = here.filter((s) => sameName(s.station_name, row.name));
    const byCode = byName.filter((s) => [bare(s.station_id), bare(s.station_code)].includes(bare(row.code)));
    const found = byCode.length ? byCode : byName.filter((s) => sameDistrict(s.district, row.district));
    const spread = Math.max(0, ...found.map((s) => Math.hypot(s.latitude - found[0]!.latitude, s.longitude - found[0]!.longitude)));
    if (!found.length || spread > 0.01) continue;
    out[`${state}|${row.code}`] = [Number(found[0]!.latitude), Number(found[0]!.longitude)];
    matched++;
  }
  total += rows.length;
  console.log(state, `${matched} of ${rows.length} placed`);
}
writeFileSync(new URL('../helper/stations.json', import.meta.url), JSON.stringify(out, null, 0).replaceAll('],', '],\n') + '\n');
console.log(`${Object.keys(out).length} of ${total} placed`);
