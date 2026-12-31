# RainScope Malaysia

Will it rain on me soon? Pick a spot in Malaysia and get one plain answer, with the evidence under it.

Live site: https://jeemok.github.io/rainscope-kl/ (Malay: https://jeemok.github.io/rainscope-kl/ms/)

## How it decides

- **Now** comes from radar. The app reads the RainViewer radar pixels around your spot: rain overhead, the nearest rain within 40 km, or no radar coverage.
- **Later** comes from eight global forecast models on Open-Meteo. It counts how many show at least 0.5 mm of rain in each hour. That count is agreement between models, not a probability.
- **Ground checks** come from JPS rain gauges, airport weather reports and visitors, through a small helper service. A visitor or airport nearby can confirm or question the radar. Gauges are shown but don't change the headline, because they cover the past hour.
- **Cameras** near Johor Bahru are Singapore's open-data road cameras at the two crossings. They are for looking at, and don't change the answer.
- **Warnings** come from MET Malaysia through data.gov.my. A warning is raised at the top when its text names your state.

The rules are in `src/lib/verdict.ts`. If a source fails, the answer says so instead of guessing. The thresholds are judgement calls and have not been checked against rain gauges.

## Development

Needs Node 22 or later, and Google Chrome for the browser tests.

```bash
npm install
npm run dev        # http://localhost:5173/rainscope-kl/
npm test           # logic
npm run build
npm run test:e2e   # the built site in Chrome, with every API stubbed
```

The site is static: TypeScript, Vite and Leaflet, with no UI framework or API keys. It works without the helper service, and then shows no ground checks.

| Path | What it holds |
| --- | --- |
| `src/lib/` | Data sources and decision logic, with no page code |
| `src/lib/text.ts` | All wording set by scripts, in English and Malay |
| `ms/` | The Malay pages. Change them together with the English ones |
| `src/map.ts` | The map and radar frames |
| `src/main.ts` | Everything on the page |
| `helper/` | The helper service (a Cloudflare Worker) and its station locations |
| `scripts/` | Rebuild the station list, and score radar against gauges |
| `public/` | Files served as they are: icon, sitemap, `llms.txt`, IndexNow key |

## Deployment

Every push to `main` is tested, built and deployed to GitHub Pages by `.github/workflows/pages.yml`. Pull requests are tested only. In **Settings → Pages**, the source must be **GitHub Actions**.

After a deploy, the workflow tells IndexNow that the homepage changed. For Google, submit `https://jeemok.github.io/rainscope-kl/sitemap.xml` in Search Console.

## Helper service

Browsers can't read the gauge or airport pages directly, so `helper/` collects them on a schedule: one state a minute, everything every 20 minutes. It fits Cloudflare's free plan. Wrangler needs Node 22.19 or later.

```bash
cd helper
npx wrangler login
npx wrangler d1 create rainscope                  # copy the database_id into wrangler.toml
npx wrangler d1 execute rainscope --remote --file schema.sql
openssl rand -hex 32 | npx wrangler secret put SALT
npx wrangler deploy                               # prints the service address
```

Then set a GitHub Actions **variable** named `HELPER_URL` to that address and deploy the site again. To switch a source off, remove it from `SOURCES` in `wrangler.toml` and deploy the helper.

## Visitor counts

`npm run stats` prints the last 30 days, and `npm run stats -- 7` the last 7. The site sends a name such as `search` and the helper adds one to that day's total. The names, and the daily cap on each, are in `helper/counts.ts`. No IP address, ID, typed text or place is stored, only the state someone searched for. The better-npm-audit website uses the same counter, with names starting `audit:`. Browsers that ask not to be tracked aren't counted. To stop counting, remove `counts` from `SOURCES`.

Cloudflare Web Analytics measures visits, countries, referring sites and loading speed on all four pages. See the numbers in the Cloudflare dashboard. `src/lib/analytics.ts` loads it with the same do-not-track check, and searches don't count as extra visits.

## Accuracy log

`accuracy.yml` compares radar with the gauges every hour and logs the counts on the `accuracy` branch. Use that log before changing any rain threshold.

## Limits

- Free data sources with usage terms: see [SOURCES.md](SOURCES.md) before any commercial use or heavy traffic.
- Showers are often smaller than a radar pixel (about 1.2 km) or a forecast grid cell.
- This is not an official warning service. Follow [MET Malaysia](https://www.met.gov.my/) for safety decisions.
