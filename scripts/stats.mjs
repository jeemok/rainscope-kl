/** Prints the visitor counts for RainScope and the better-npm-audit website. Usage: npm run stats [-- <days>]. Needs "wrangler login" once. */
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
const line = (label, n) => console.log(`  ${label.padEnd(30)}${String(n).padStart(7)}`);

function section(title, list, labels, daily, more) {
  console.log(`\n${title}, ${from} to today (Malaysian time)\n`);
  if (!list.length) return console.log('  Nothing counted yet.');
  const total = (...names) => sum(list.filter((r) => names.includes(r.name)));
  for (const [label, ...names] of labels) line(label, total(...names));
  more?.(list);
  console.log(`\n  By day${daily.map(([label]) => label.padStart(12)).join('')}`);
  for (const day of [...new Set(list.map((r) => r.day))])
    console.log(`  ${day.slice(5)} ${daily.map(([, ...names]) => String(sum(list.filter((r) => r.day === day && names.includes(r.name)))).padStart(12)).join('')}`);
}

const isAudit = (r) => r.name.startsWith('audit:');
section('RainScope', rows.filter((r) => !isAudit(r)), [
  ['Page opens', 'open-en', 'open-ms'], ['  English', 'open-en'], ['  Malay', 'open-ms'],
  ['Searches', 'search'], ['  Found nothing', 'search-none'], ['Used "Use my location"', 'locate'],
  ['Rain reports sent', 'report'], ['Shares', 'share'], ['Radar played', 'play'],
], [['Opens', 'open-en', 'open-ms'], ['Searches', 'search']], (list) => {
  const states = new Map();
  for (const r of list) if (r.name.startsWith('state:')) states.set(r.name.slice(6), (states.get(r.name.slice(6)) ?? 0) + r.n);
  if (states.size) console.log('\n  States searched for');
  for (const [name, n] of [...states].sort((a, b) => b[1] - a[1])) line(`  ${name}`, n);
});
section('better-npm-audit website', rows.filter(isAudit), [
  ['Page opens', 'audit:open'], ['Copied the run command', 'audit:copy-run'], ['Copied the install command', 'audit:copy-install'],
  ['Copied the AI agent prompt', 'audit:copy-prompt'], ['Went to GitHub', 'audit:github'], ['Went to npm', 'audit:npm'], ['Went to Buy Me a Coffee', 'audit:coffee'],
], [['Opens', 'audit:open'], ['Copies', 'audit:copy-run', 'audit:copy-install', 'audit:copy-prompt'], ['GitHub', 'audit:github']]);
console.log('\nOpens are page loads, not unique people. RainScope’s rain guides aren’t counted.\n');
