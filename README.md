# RainScope Malaysia

Open-source, Malaysia-wide hyperlocal rain intelligence prototype.

Live site: https://jeemok.github.io/rainscope-kl/

## What it does

- Explore a Malaysia-wide interactive map and select a point for a local forecast.
- Search Malaysian towns and postcodes using Open-Meteo Geocoding.
- View model-estimated current conditions and a 2-hour, 15-minute precipitation outlook.
- Toggle recent RainViewer radar imagery.
- Display approved public camera snapshots when their image URLs load in the browser.
- Link to official Malaysian weather and flood information sources.

## Important limitations

- Open-Meteo values are numerical weather-model estimates, not on-site measurements or rain-gauge readings.
- The map uses the standard OpenStreetMap raster tile service. It is suitable for modest interactive prototype use only; follow the tile usage policy and move to an appropriate hosted or self-managed provider before significant or commercial traffic.
- Camera support is currently for HTTPS image snapshots only. Direct video streams are not supported.
- A successful image load does not prove that a camera is live, current, or licensed for reuse. Camera submissions must be reviewed for public access and reuse permission. The browser check does not independently verify image freshness.
- The camera registry starts empty. No camera feed is claimed to be available until one has been submitted, reviewed and added.
- RainViewer radar coverage, refresh timing and service terms should be checked before relying on it operationally.
- This is not an official warning service. Follow MET Malaysia for safety-critical weather alerts.

## Camera submissions

Use the [public camera submission form](https://github.com/jeemok/rainscope-kl/issues/new?template=camera-submission.yml). Submit only publicly accessible feeds that are suitable for third-party viewing. Do not submit private, residential or security-sensitive cameras.

Reviewed image feeds are added to `cameras.json` with:

- `name`: camera label
- `area`: city / area / state
- `lat`, `lon`: camera coordinates
- `url`: direct HTTPS image URL
- `type`: `image`
- `source`: camera operator or source

Do not add a camera solely because its page is publicly viewable. Confirm that direct embedding and reuse are permitted.

## Development

The site is static. Serve the repository root over HTTP rather than opening the HTML file directly, because the dashboard loads the camera registry and public APIs:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Deployment

GitHub Actions extracts the original v0.1 archive for supporting project files, then copies the root `index.html` and `cameras.json` into the Pages artifact. The deployed dashboard is therefore maintained in the root `index.html`.

In **Settings → Pages**, use **GitHub Actions** as the build and deployment source.
