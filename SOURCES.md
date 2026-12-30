# Data sources

| Source | Used for | Terms to know |
| --- | --- | --- |
| [RainViewer](https://www.rainviewer.com/api.html) | Radar frames for the past 2 hours, and the coverage mask | Personal and educational use. Visible credit with a link is required. No uptime promise. |
| [Open-Meteo forecast](https://open-meteo.com/en/docs) | Hourly rain from eight global models | Free for non-commercial use, under 10,000 calls a day. CC BY 4.0. |
| [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) | Town search | As above. |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Postcodes, venues, and naming a tapped spot | At most one request a second. No search-as-you-type. |
| [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) | Base map | Light use only. Move to a paid or self-hosted provider if traffic grows. |
| [data.gov.my](https://developer.data.gov.my/) | MET Malaysia warnings | Open data. |

## Things learned the hard way

- **RainViewer stops at zoom 7.** Beyond that it returns status 200 with a "Zoom Level Not Supported" picture, so a status check won't notice.
- **Its smoothing option erases small showers.** Over Kuala Lumpur on 30 December 2026 it cut a shower from 46 rainy pixels to 15. The app uses unsmoothed tiles.
- **A transparent radar pixel can mean "no radar here".** Check the coverage mask before calling it dry.
- **Open-Meteo's 15-minute rain is not real detail in Malaysia.** It is the hourly value split into four, so the app shows hours.
- **Hourly rain covers the hour before its timestamp.** The 3 pm value is rain from 2 to 3 pm.
- **MET sea warnings name states but mean their waters.** They never trigger the state alert.

## Principles

1. Never present forecast output as an observation.
2. Describe radar strength in words. Don't turn it into a rainfall rate.
3. When data is missing, say so. Missing is not dry, and a failed warnings check is not an all-clear.
4. Don't claim street-level accuracy without checking against rain gauges.
