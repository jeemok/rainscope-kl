# RainScope Malaysia — data source register

## Integrated into the dashboard

- **Open-Meteo Forecast API** — point-based model fields, 15-minute precipitation estimates and hourly precipitation probability. These are model outputs, not observations from the selected venue. Review service terms and commercial-use requirements before commercial deployment. https://open-meteo.com/en/docs
- **Open-Meteo Geocoding API** — location search restricted to Malaysia using the `countryCode=MY` parameter. https://open-meteo.com/en/docs/geocoding-api
- **RainViewer Weather Maps API** — latest available past radar frame and tile imagery. Treat as best-effort and verify current coverage, terms and availability. https://www.rainviewer.com/api/weather-maps-api.html
- **OpenStreetMap standard raster tiles** — interactive map tiles from `tile.openstreetmap.org`, with visible attribution. The OSM tile service is capacity-limited and has no SLA. Do not bulk download, prefetch or bypass caching. For meaningful production traffic, use an appropriate hosted provider or self-host. https://operations.osmfoundation.org/policies/tiles/

## Linked official information

- **MET Malaysia** — official forecasts and warnings. Linked, not currently ingested into the selected-point calculation. https://www.met.gov.my/
- **data.gov.my** — Malaysia open data portal. Linked as a discovery source, not currently fused into the current point reading. https://data.gov.my/
- **JPS Public Infobanjir** — rainfall / hydrological telemetry discovery source. Linked, not ingested into the current point reading. https://publicinfobanjir.water.gov.my/
- **DBKL KLCCC** — official Kuala Lumpur traffic information and camera portal. Linked as a source to investigate; the portal itself is not embedded or treated as an active camera feed. https://klccc.dbkl.gov.my/

## Community camera registry

- **`cameras.json`** — reviewed public HTTPS image snapshot sources submitted by the community. The registry is initially empty.
- The browser tests whether an image URL loads. This confirms only that an image can be rendered at check time; it does not establish that the image is current, that the camera is live, or that redistribution is licensed.
- Camera inclusion requires a review of source ownership, public access, embedding permission and applicable reuse terms.
- Video streams, authenticated pages, private CCTV and security-sensitive cameras are not supported.

## Design and data principles

1. Never label model output as an observed sensor reading.
2. Display source and model timestamps wherever possible.
3. Distinguish data availability from data freshness and source permission.
4. Do not infer venue rainfall rate from radar reflectivity without validated quantitative precipitation estimation.
5. Keep current-condition confidence separate from forecast confidence.
6. Public visibility is not the same as permission to embed, cache, redistribute or use commercially.
7. Do not claim court-level accuracy until validated against local rain gauges or reliable on-site observations.
8. This project is independent and is not an official weather-warning service.
