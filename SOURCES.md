# Data sources

| Source | Used for | Terms to know |
| --- | --- | --- |
| [RainViewer](https://www.rainviewer.com/api.html) | Radar frames for the past 2 hours, and the coverage mask | Personal and educational use. Visible credit with a link is required. No uptime promise. |
| [Open-Meteo forecast](https://open-meteo.com/en/docs) | Hourly rain from eight global models | Free for non-commercial use, under 10,000 calls a day. CC BY 4.0. |
| [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) | Town search | As above. |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Postcodes, venues, and naming a tapped spot | At most one request a second. No search-as-you-type. |
| [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) | Base map | Light use only. Move to a paid or self-hosted provider if traffic grows. |
| [data.gov.my](https://developer.data.gov.my/) | MET Malaysia warnings, and gauge locations | Open data. |
| [JPS Public Infobanjir](https://publicinfobanjir.water.gov.my/) | Rain gauge readings | No reuse terms found. Credited with a link, and read once per state every 20 minutes. Switch off with `SOURCES` if JPS objects. |
| [aviationweather.gov](https://aviationweather.gov/data/api/) | Airport weather reports | Public US government service. |
| [Waze embed](https://developers.google.com/waze/iframe) | Waze's own map, shown for the chosen place. Waze receives that location | Keep it separate from other maps. Waze's terms forbid collecting or republishing its reports. |
| [WMO climate normals 1991–2020](https://www.ncei.noaa.gov/data/oceans/archive/arc0216/0253808/5.5/data/0-data/Region-5-WMO-Normals-9120/Malaysia/CSV/) | Monthly averages in the rain guide | Published by NOAA. Credited with a link. |
| [data.gov.sg traffic images](https://data.gov.sg/datasets/d_6cdb6b405b25aaaacbaf7689bcc6fae0/view) | Road cameras at the two Johor crossings | Singapore Open Data Licence. Credit and a link to the licence are required. |

## Things learned the hard way

- **RainViewer stops at zoom 7.** Beyond that it returns status 200 with a "Zoom Level Not Supported" picture, so a status check won't notice.
- **Its smoothing option erases small showers.** Over Kuala Lumpur on 30 December 2026 it cut a shower from 46 rainy pixels to 15. The app uses unsmoothed tiles.
- **A transparent radar pixel can mean "no radar here".** Check the coverage mask before calling it dry.
- **Open-Meteo's 15-minute rain is not real detail in Malaysia.** It is the hourly value split into four, so the app shows hours.
- **Hourly rain covers the hour before its timestamp.** The 3 pm value is rain from 2 to 3 pm.
- **MET sea warnings name states but mean their waters.** They never trigger the state alert.

- **The open-data rain gauge feed stopped in February 2024.** It still answers normally, so check the dates. The live readings are on the JPS site.
- **JPS's "Daily Rainfall" heading covers several date columns.** The past hour is the last column.
- **Radar over-reports rain on the ground.** On 31 December 2026 at 11 am, radar showed rain at 140 gauges and 34 of them recorded 0.5 mm or more. It caught 16 of the 19 with 2 mm or more. Radar counted as wet if any picture in that hour showed rain in the 3×3 pixels around the gauge, which raises the false alarms. That is one snapshot.

- **Most "live camera" pages for Malaysia don't have camera pictures.** On 31 December 2026, Jalanow's LDP and Penang Bridge pictures were traffic maps, MYSGRoad's NKVE pictures were from August, and all three cameras on KLCCC's page were offline. Look at the picture before adding a source.

- **Don’t use ERA5 for monthly rainfall in Malaysia.** Averaged over 2016–2025, it gave Kuantan 354 mm in December. The 1991–2020 station record says 717 mm.

## Principles

1. Never present forecast output as an observation.
2. Describe radar strength in words. Don't turn it into a rainfall rate.
3. When data is missing, say so. Missing is not dry, and a failed warnings check is not an all-clear.
4. Don't claim street-level accuracy without checking against rain gauges.
