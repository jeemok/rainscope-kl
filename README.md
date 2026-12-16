# RainScope KL

Open-source hyperlocal weather explorer for Klang Valley, Malaysia.

The full static website and project documentation are in [`rainscope-kl-v0.1.zip`](./rainscope-kl-v0.1.zip). The archive includes the interactive Leaflet map, Open-Meteo point forecasts, 15-minute precipitation estimates, RainViewer radar timeline, official data.gov.my weather feeds, source register and a GitHub Pages workflow.

## Deploy

A GitHub Actions workflow extracts the archive and publishes the site to GitHub Pages on every push to `main`. In **Settings → Pages**, set the build and deployment source to **GitHub Actions** if it is not already selected.

## Accuracy and licensing

This is a prototype. Point forecasts are model output, not measurements at an individual venue. JPS, CCTV and Himawari are discovery links and are not yet fused into the point reading. Review each provider's current terms before commercial use.
