# Data sources and licences

The code in this repository is under the MIT licence (`LICENSE`). The data files in it come
from the sources below, under the licences shown. Each source's licence applies to that data
and to what is derived from it.

## Data files in this repository

| Files | Source | Licence |
| --- | --- | --- |
| `dist/asgs-ed4.nq.gz`, `dist/reports/`, `reports/` | [ABS, ASGS Edition 4](https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs/edition-4-july-2026-june-2031) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pattern/study/areas/canberra-2003.*`, `pattern/study/areas/damage/canberra-2003.geojson` | [ACT Government, ACT 2003 bushfire data](https://www.data.act.gov.au/d/sksx-b49e) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pattern/study/areas/yasi-2011.*` | [Bureau of Meteorology, Tropical Cyclone Database](https://www.bom.gov.au/cyclone/tropical-cyclone-knowledge-centre/databases/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pattern/travel/studies/*/scenarios.geojson` | Road closures drawn over [OpenStreetMap](https://www.openstreetmap.org/copyright) roads. © OpenStreetMap contributors | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `pattern/study/areas/sitreps/yasi-2011.trig` | Made up for the demo; not records of 2011 | MIT, with the code |

## Sources the ETL jobs fetch

The jobs in this repository download these sources and build the KG and the map files from
them. None of their data is committed. `pattern/catalog/catalog.ttl` records each source with its
licence and landing page.

| Source | Licence |
| --- | --- |
| ABS: ASGS Edition 4 and its correspondences, Census 2021 General Community Profile and Mesh Block counts, SEIFA 2021, Regional population, Counts of Australian Businesses, Building approvals, OSCA and ANZSIC | CC BY 4.0 |
| [G-NAF](https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf), Geoscape Australia | [G-NAF Open End User Licence Agreement](https://data.gov.au/data/dataset/geocoded-national-address-file-g-naf/resource/09f74802-08b1-4214-a6ea-3591b2753d30) |
| AIHW MORT books; Aged care service list; Queensland state school centre details; Victorian and Queensland Heritage Registers; AIDR Knowledge Hub disaster events; BoM Tropical Cyclone Database; ACT 2003 bushfire data | CC BY 4.0 |
| DRFA activation history | CC BY 2.5 AU |
| Wikipedia articles about places | CC BY-SA 4.0 |
| OpenStreetMap: hospitals and the Australia extract | ODbL 1.0 |
