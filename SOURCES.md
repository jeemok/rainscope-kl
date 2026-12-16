# RainScope KL — data source register

- **Open-Meteo Forecast API** — point model fields, 15-minute precipitation and hourly rain probability. Model output, not a local gauge; check API terms before commercial use. https://open-meteo.com/en/docs
- **RainViewer Weather Maps API** — recent radar frames and tiles. Best-effort; verify coverage and current API terms. https://www.rainviewer.com/api/weather-maps-api.html
- **data.gov.my / MET Malaysia** — official general forecasts and weather warnings; CC BY 4.0. https://developer.data.gov.my/realtime-api/weather
- **MET Malaysia Nowcasting** — linked, not ingested. https://www.met.gov.my/en/nowcasting/
- **JPS Public Infobanjir** — rainfall / hydrological telemetry discovery link; not ingested. https://publicinfobanjir.water.gov.my/
- **DBKL KLCCC CCTV** — public camera portal; access and reuse permissions need validation. https://klccc.dbkl.gov.my/
- **NOAA / JMA Himawari-9** — satellite imagery discovery link; not ingested. https://registry.opendata.aws/noaa-himawari/
- **ECMWF Open Data** — research candidate; CC BY 4.0. https://www.ecmwf.int/en/forecasts/datasets/open-data
- **NASA GPM IMERG** — research candidate; coarse resolution / latency. https://gpm.nasa.gov/data/imerg
- **Meteostat** — historical station data candidate, not real-time. https://meteostat.net/

## Design principles

1. Never label model output as an observed sensor reading.
2. Preserve source, units, observation/retrieval timestamps, spatial resolution and quality flags.
3. Show stale or unavailable feeds explicitly.
4. Do not infer venue rainfall rate from radar reflectivity without validated quantitative precipitation estimation.
5. Keep current-condition confidence separate from forecast confidence.
6. Treat CCTV access and image reuse as separate permissions.
7. Do not claim court-level accuracy until validated against a local rain gauge or reliable on-site observation.
