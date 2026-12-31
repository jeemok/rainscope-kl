/** Prints the visitor counts. Usage: npm run stats [-- <days>]. Needs "wrangler login" once. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const days = Math.min(Math.max(Number.parseInt(process.argv[2] ?? '30', 10) || 30, 1), 365);
const from = new Date(Date.now() + 8 * 3_600_000 - (days - 1) * 86_400_000).toISOString().slice(0, 10);
// Wrangler needs a newer Node than this project does, so npx fetches one just for it.
const run = spawnSync('npx', ['-y', '-p', 'node@22', '-p', 'wrangler@latest', '-c',
  `wrangler d1 execute rainscope --remote --json --command "SELECT day, name, n FROM counts WHERE day >= '${from}' ORDER BY day"`],
{ cwd: fileURLToPath(new URL('../helper', import.meta.url)), encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } });
let rows;
try { rows = JSON.parse(run.stdout.slice(run.stdout.indexOf('[')))[0].results; } catch { /* reported below */ }
if (!Array.isArray(rows)) {
  console.error(run.stderr || run.stdout || run.error);
  console.error('Couldn’t read the counts. If it mentions logging in, run: cd helper && npx -p node@22 -p wrangler wrangler login');
  process.exit(1);
}

const sum = (list) => list.reduce((total, r) => total + r.n, 0);
const total = (name) => sum(rows.filter((r) => r.name === name));
console.log(`\nRainScope, ${from} to today (Malaysian time)\n`);
if (!rows.length) { console.log('Nothing counted yet.'); process.exit(0); }
const line = (label, n) => console.log(`  ${label.padEnd(30)}${String(n).padStart(7)}`);
line('Page opens', total('open-en') + total('open-ms'));
line('  English', total('open-en'));
line('  Malay', total('open-ms'));
line('Searches', total('search'));
line('  Found nothing', total('search-none'));
line('Used "Use my location"', total('locate'));
line('Rain reports sent', total('report'));
line('Shares', total('share'));
line('Radar played', total('play'));
const states = Object.entries(Object.groupBy?.(rows.filter((r) => r.name.startsWith('state:')), (r) => r.name.slice(6)) ?? {}).map(([name, list]) => [name, sum(list)]).sort((a, b) => b[1] - a[1]);
if (states.length) { console.log('\nStates searched for'); for (const [name, n] of states) line(name, n); }
console.log('\nBy day                        Opens  Searches');
for (const day of [...new Set(rows.map((r) => r.day))]) {
  const of = (...names) => sum(rows.filter((r) => r.day === day && names.includes(r.name)));
  console.log(`  ${day}${String(of('open-en', 'open-ms')).padStart(23)}${String(of('search')).padStart(10)}`);
}
console.log('\nOpens are page loads, not unique people. The rain guides aren’t counted.\n');
