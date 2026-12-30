# RainScope Malaysia

Will it rain on me soon? Pick a spot in Malaysia and get one plain answer, with the evidence under it.

Live site: https://jeemok.github.io/rainscope-kl/

## How it decides

- **Now** comes from radar. The app reads the RainViewer radar pixels around your spot: rain overhead, the nearest rain within 40 km, or no radar coverage.
- **Later** comes from eight global forecast models on Open-Meteo. It counts how many show at least 0.5 mm of rain in each hour. That count is agreement between models, not a probability.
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

It is a static site: TypeScript, Vite and Leaflet, with no UI framework, server or API keys.

| Path | What it holds |
| --- | --- |
| `src/lib/` | Data sources and decision logic, with no page code |
| `src/map.ts` | The map and radar frames |
| `src/main.ts` | Everything on the page |
| `public/` | Files served as they are: icon, sitemap, `llms.txt`, IndexNow key |

## Deployment

Every push to `main` is tested, built and deployed to GitHub Pages by `.github/workflows/pages.yml`. Pull requests are tested only. In **Settings → Pages**, the source must be **GitHub Actions**.

After a deploy, the workflow tells IndexNow that the homepage changed. For Google, submit `https://jeemok.github.io/rainscope-kl/sitemap.xml` in Search Console.

## Limits

- Free data sources with usage terms: see [SOURCES.md](SOURCES.md) before any commercial use or heavy traffic.
- Showers are often smaller than a radar pixel (about 1.2 km) or a forecast grid cell.
- This is not an official warning service. Follow [MET Malaysia](https://www.met.gov.my/) for safety decisions.
