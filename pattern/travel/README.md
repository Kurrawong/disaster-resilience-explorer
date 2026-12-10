# Travel times of the hazard studies

Drive times inside each hazard study polygon of `pattern/study/areas`, for a baseline and two road
closures, precomputed with Valhalla (pm decisions `travel-time-precompute-only`,
`travel-exit-time-and-rings` and `travel-precompute-per-study`). Two studies have them:
`yasi-2011` (Cyclone Yasi, Bruce Highway closures) and `canberra-2003` (the 2003 Canberra bushfire
burn area, closures in Weston Creek; see [Canberra 2003](#canberra-2003)). Each study's settings are
in `studies/<stem>/`: `study.json` and `scenarios.geojson`. There are three measures:

- minutes from each Mesh Block to the nearest hospital, and to each of the hospitals within 360
  minutes;
- minutes from each Mesh Block to the nearest road crossing of the study boundary (time to get out),
  with each SA1's route to its crossing;
- minutes from one point in each SA1 to every Mesh Block (rings).

The Area Brief draws them as the Travel time layer. Its section on the left picks the measure
(Nearest hospital or Time to get out), the study, and the scenario. Opening a hazard study switches
the layer to that study's files. While the layer is on, the panel of a
selected SA1 or Mesh Block shows its minutes, and an SA1's panel offers Rings from here, which shades
the Mesh Blocks by minutes from that SA1. The files hold values only, keyed by Ed4 `fid`, and the
page joins them to the SOP geometry it already reads, as it does the statistics display files
(decision `stats-display-parquet`). Nothing here goes into the RDF graph.

## Rebuild

From the repository root, with release `ed4-pattern-1` and its sources in `PATTERN_DATA`, and
`STATS_DATA` holding the output of job `mb-counts` and `CG_MB_2021_MB_2026.csv`:

```sh
just pattern::travel                                   # yasi-2011: tiles if missing, then the files
TRAVEL_STUDY=canberra-2003 just pattern::travel        # another study
TRAVEL_DATA=~/valhalla-bench just pattern::travel      # reuse the Australia extract of the 2026-12-08 benchmark
FORCE=1 just pattern::travel                           # build the tiles again from the extract on disk
just pattern::travel exit rings                        # only the time to get out and the rings
just pattern::travel rings-sample                      # estimate the rings run from 50 SA1s
```

The recipe runs on the host and needs `uv` and Docker. `precompute.py` takes the parts to run after
the output directory (`hospital`, `exit`, `rings`; all three by default), and `rings-sample`, which
times the rings matrix for 50 random SA1s and prints the estimate for the full run. `tiles.sh` downloads the Geofabrik Australia
extract into `TRAVEL_DATA/osm` (default `~/travel-data`) if it is missing, and cuts the study's
region from it: the ASGS 2026 states `region_states` of `study.json`, buffered by
`region_buffer_deg` (Queensland, 0.05°, for `yasi-2011`; the ACT, 1°, for `canberra-2003`), as
`osm/<region>.osm.pbf`. It filters `amenity=hospital` from that cut and builds the tiles, admin and
time zone databases into `TRAVEL_DATA/tiles/<region>/`. It then starts the service in container
`travel-valhalla` on `127.0.0.1:8002`. `precompute.py` writes the files below into
`$PATTERN_DATA/stacks/ed4-pattern-1/travel/<stem>/`, which the demo server serves at
`/stacks/travel/<stem>/`. The recipe stops the service at the end. For `yasi-2011`, with the
Australia extract on disk, the tiles take about 1 minute and the three parts 3 minutes 24 seconds on
Monstera (AMD Ryzen 5 7600, 60 GiB) on 2026-12-09:

| Part | Seconds per scenario | Service peak | Precompute peak |
| --- | --- | --- | --- |
| `hospital` | 12 | 3.5 GiB | 0.21 GiB |
| `exit` (crossings 5 s, routes 2 s) | 11 to 14 | 3.5 GiB | 0.26 GiB |
| `rings` | 38 to 42 | 3.7 GiB | 0.27 GiB |

Each container runs with `--memory 8g --memory-swap 8g --cpus 4`, the service with 4 threads, and
`precompute.py` in a `systemd-run --user --scope` held to 8 GiB and 400 % CPU, with DuckDB set to
4 GB and 4 threads and 4 matrix requests in flight (`TRAVEL_WORKERS`). The service peak is its
container's cgroup `memory.current`, sampled every 0.5 s (`TRAVEL_CONTAINER`); `report.json` holds
it per step under `memory`.

The rings matrix goes in blocks of 50 SA1s by 300 Mesh Blocks. A first try with 10 SA1s by all
1,816 Mesh Blocks per request, 4 in flight, took the service past 8 GiB and Docker killed it:
CostMatrix keeps one search per location, and each of these searches spans the study.

Geofabrik replaces `australia-latest.osm.pbf` every day. An extract already in `TRAVEL_DATA/osm` is
used as it is, so the same extract gives the same files. The extract date is in `scenarios.json`.

## Files

Each study directory holds these files. The rows and sizes are those of `yasi-2011`.

| File | Rows | Content |
| --- | --- | --- |
| `nearest-mb.parquet` | 1,816 | Minutes from each Mesh Block to its nearest hospital, per scenario |
| `nearest-sa1.parquet` | 268 | The same per SA1, weighted by persons |
| `surfaces-mb.parquet` | 116,250 in 147 row groups | Minutes from each Mesh Block to each hospital, per scenario |
| `surfaces-sa1.parquet` | 17,439 in 5 row groups | Minutes from each SA1 to each hospital, per scenario, weighted by persons |
| `facilities.csv` | 53 | The hospitals: index, OSM id, name, point |
| `exit-mb.parquet` | 1,816 | Minutes from each Mesh Block to its nearest boundary crossing, per scenario |
| `exit-sa1.parquet` | 268 | The same per SA1, weighted by persons |
| `exits.csv` | 68 | The boundary crossings: index, OSM way, road name, ref, class, point |
| `exit-routes.geojson` | 274 lines for 802 routes | Each SA1's route to its crossing, per scenario |
| `rings-sa1.parquet` | 433,476 in 268 row groups | Minutes from each SA1 to each Mesh Block, per scenario |
| `scenarios.json` | 3 | The scenarios, their closures and the run's versions |
| `report.json` | | Counts, sizes, timings, memory and checks of the run |

The sizes on 2026-12-09: `surfaces-mb.parquet` 666 KB, `exit-routes.geojson` 487 KB (gzip about
100 KB), `rings-sa1.parquet` 3.2 MB with a footer of 147 KB; every other file is under 35 KB.

Minutes are whole minutes of Valhalla `auto` time, rounded. A time over 360 minutes, or a target
Valhalla cannot reach, is null in the nearest and exit files and absent from `surfaces-mb.parquet`
and `rings-sa1.parquet`.

**`nearest-mb.parquet`**, sorted by `fid`:

| Column | Type | Content |
| --- | --- | --- |
| `fid` | int32 | The Mesh Block's fid in `mb.parquet` of the release |
| `hospital.<scenario>` | int16 | Minutes to the nearest hospital, or null |
| `hospital.<scenario>.facility` | int16 | That hospital's index in `facilities.csv` |

**`nearest-sa1.parquet`**, sorted by `fid` (the SA1's fid in `sa1.parquet`), with the same columns.
The minutes are the mean of the SA1's Mesh Block minutes, weighted by Census 2021 usual residents,
rounded. Only the SA1's Mesh Blocks inside the study polygon count, and Mesh Blocks with a null are
left out of the mean. The persons are the Ed3 Mesh Block counts of job `mb-counts` moved to Ed4 Mesh
Blocks with `RATIO_FROM_TO` of `CG_MB_2021_MB_2026`. An SA1 whose Mesh Blocks have no persons takes
the plain mean (10 SA1s). The facility is the hospital nearest to most of the SA1's Mesh Blocks; a
tie goes to the lower index.

**`exit-mb.parquet`** and **`exit-sa1.parquet`** have the layout of the nearest files, with columns
`exit.<scenario>` (minutes to the nearest crossing) and `exit.<scenario>.crossing` (its index in
`exits.csv`), and the SA1 minutes and crossing are made the same way.

**`surfaces-mb.parquet`**: columns `facility` (int16), `scenario` (string), `fid` (int32) and
`minutes` (int16). Each row group holds one hospital and one scenario, sorted by `fid`. Row groups
are in hospital index order, and within a hospital in the order of `scenarios.geojson`. A pair with
no Mesh Block within 360 minutes has no row group. The page reads one row group with an HTTP range
read, using the `facility` statistics in the footer to find it.

**`surfaces-sa1.parquet`**: the same columns as `surfaces-mb.parquet`, per SA1. The minutes are the
mean of the SA1's Mesh Block minutes to that hospital in `surfaces-mb.parquet`, weighted by persons
as in `nearest-sa1.parquet`, rounded. A Mesh Block over 360 minutes from the hospital is left out of
the mean, and an SA1 with none under it has no row for that hospital. Rows are sorted by `fid`, then
scenario and minutes, so the rows of one SA1 are one run. The row groups hold 4,096 rows each, and
the page reads only those whose `fid` statistics span the selected SA1. The file is derived from
`surfaces-mb.parquet` without Valhalla, so it can be made again from the files on disk:

```sh
PATTERN_DATA=~/pattern-data STATS_DATA=~/stats-data \
  uv run --script pattern/travel/precompute.py --surfaces-sa1 ~/pattern-data/stacks/ed4-pattern-1/travel
```

An SA1's minutes to its nearest hospital in `nearest-sa1.parquet` can be lower than its minutes to
the same hospital here: there each Mesh Block counts its own nearest hospital, here every Mesh Block
counts the one hospital.

**`facilities.csv`**: `index`, `osm_id` (`node/…`, `way/…` or `relation/…`), `name`, `lon`, `lat`.
The point is the point on surface of the OSM feature.

**`exits.csv`**: `index`, `osm_id` (`way/…`), `name` (the OSM `name`, else its `ref`, else empty),
`ref`, `highway`, `lon`, `lat`. The point is where the way crosses the study boundary. Rows are in
order of longitude.

**`exit-routes.geojson`**: one LineString feature per distinct line, with property `routes`, a list
of `{fid, scenario, crossing, minutes}`: the SA1s and scenarios whose route is that line. Most SA1s
take the same route in two or three scenarios, so 802 routes need 274 lines. A route starts at the
point of the SA1's most-populated Mesh Block (ties to the lower fid) and ends at the SA1's crossing in
`exit-sa1.parquet`, so the road name in the panel and the line agree. Its `minutes` is that one
point's time, which can differ from the SA1's weighted mean. Lines are simplified to 0.0005° (about
50 m) and rounded to 5 decimals. Valhalla found no route for 2 of the 804 pairs.

**`rings-sa1.parquet`**: columns `origin` (int32, the SA1 fid), `fid` (int32, the Mesh Block fid)
and `minutes.<scenario>` (int16, null over 360 minutes) for each scenario. Each row group holds one
SA1, sorted by Mesh Block fid, and row groups are in SA1 fid order. A Mesh Block over 360 minutes in
every scenario has no row. The origin is the SA1's most-populated Mesh Block point, as for the
routes, and the targets are all 1,816 origin Mesh Blocks. The page finds an SA1's row group from the
`origin` statistics in the footer, which at 147 KB is small enough to read whole, so there is no
separate index file. `TRAVEL_SCENARIOS` (comma-separated ids) limits the part to some scenarios;
the full run of 2026-12-09 took 2 minutes for all three, so it was not split.

**`scenarios.json`**: per scenario `id`, `label`, `closure_wkt`, `closure_form`
(`exclude_polygons`, `exclude_locations` or null), `osm_extract_date`, `valhalla_image` (digest),
`valhalla_version`, `cap_minutes` and `run_seconds` (seconds per part).

## Origins

The origins are the 1,816 Mesh Blocks, of every category, whose point on surface lies inside the
study polygon `pattern/study/areas/yasi-2011.geojson`: Cyclone Yasi's BoM track `AU201011_14U`
buffered by 100 km (`pattern/study/README.md`). They fall in 268 SA1s. Each is routed from its point
on surface. Until 2026-12-09 the origins were the Residential Mesh Blocks in a box, which left
non-residential Mesh Blocks without a value.

## Hospitals

The hospitals are the OSM features (nodes, ways and relations) tagged `amenity=hospital` in the
study's region extract, as points on surface, ordered by straight-line distance from the `centre` of
`study.json`, for `yasi-2011` 146.0° E, 18.0° S. Until 2026-12-09 they came from the whole Australia
extract; the nearest Yasi hospitals are all inside the Queensland cut either way.
A feature at the same point to three decimals as one already kept, or with the same name within
about 2 km, is dropped as a second mapping of the same place. The nearest `facilities` (50 for Yasi) are kept, out to
Normanton Hospital, then every other hospital that is the nearest in a straight line to some origin:
Julia Creek, Cloncurry and Mount Isa Base. Without these three, 76 Mesh Blocks around Cloncurry and
Julia Creek would take a hospital hundreds of kilometres away as their nearest. OSM tags some
primary health centres as hospitals, and those are in the list.

## Boundary crossings

The crossings are where OSM ways tagged `highway` motorway, trunk, primary, secondary, tertiary,
unclassified, residential, living_street or a `_link` of these cross the edge of the study polygon,
on the part of the edge inside the ASGS 2026 states `land_states` of `study.json` (for Yasi,
Queensland), so the sea part of the edge has none. Tracks and service roads are left out: most are station and property access that ends
past the edge. `osmium extract` cuts the ways near the edge (a 0.02° band) from the region
extract before the intersection. A crossing within 1 km of one already kept is dropped, taking the
higher road class first, so a dual carriageway or a road that crosses the edge twice in 1 km counts
once. 68 crossings remain. Valhalla snaps each crossing to the nearest road edge.

## Scenarios

The scenarios of `yasi-2011` (those of `canberra-2003` are under [Canberra 2003](#canberra-2003)).

`studies/<stem>/scenarios.geojson` holds the closure geometry. The page labels its scenario picker from
`scenarios.json`.

| id | Label | Closure |
| --- | --- | --- |
| `baseline` | No closures | none |
| `bruce-murray-kennedy` | Bruce Highway closed, Murray River to Kennedy | `exclude_polygons`: every road inside the box 145.86° to 145.97° E, 18.05° to 18.20° S |
| `tully-bridge` | Bruce Highway bridge over the Tully River closed | `exclude_locations`: the road edge nearest 145.940082° E, 17.990989° S |

In the 2026-12-09 run the Bruce Highway closure changes the nearest-hospital time of 95 Mesh Blocks
and the time to get out of 64, and cuts 6 more Mesh Blocks off from every hospital and crossing
within 360 minutes; the Tully bridge closure changes 114 and 29.

## Valhalla settings

- Image `ghcr.io/valhalla/valhalla-scripted`, digest
  `sha256:dc1af2bbb61dbc9b8fda66a10cd32eaa85cbf473d19506ff73c542053c479fbc` (Valhalla 3.9.3), and
  osmium `iboates/osmium`, digest `sha256:b051860d…`, both pinned in `tiles.sh` and
  `precompute.py`.
- The admin database is built from the full Australia extract. The Queensland cut drops the
  Australia boundary relation, and an admin database without it holds no areas, so every road
  takes the drive-on-right default.
- `service_limits.auto.max_matrix_distance` is 2,000 km and `thor.costmatrix.allow_second_pass` is
  true. At 700 km, 12 % of baseline cells were null and closures turned detours into nulls, because
  the distance limit also bounds the matrix search.
- The costmatrix hierarchy limits are the defaults. Removing them also fills the nulls, but the
  baseline matrix ran over 10 minutes.
- Default speeds come from OpenStreetMapSpeeds commit `c9c6872`, checked by SHA-256 in `tiles.sh`.
- `valhalla.json` is the whole configuration of the 2026-12-08 run, except `mjolnir.concurrency`, which
  was 12 then and is 4 now; it only sets the tile build threads. It also raises
  `max_matrix_location_pairs` to 1,000,000, `max_locations` to 20,000, the isochrone limits, and
  the exclude limits (`max_exclude_polygons_length` 100,000, `max_exclude_locations` 100).

## Checks

`report.json` holds, for the run, per part (`hospital`, `exit`, `rings`):

- the rows and bytes of each file, the row groups of `surfaces-mb.parquet` and `rings-sa1.parquet`,
  and the footer bytes of `rings-sa1.parquet`;
- the seconds per scenario, and the memory peaks per step;
- for `hospital` and `exit`, per scenario the median and 95th percentile of the nearest minutes, the
  Mesh Blocks with a null, and the Mesh Blocks whose minutes differ from the baseline, and 10 random
  matrix cells routed again with `/route`, which must give the same minutes (10 of 10 in both parts
  on 2026-12-09);
- for `hospital`, a read of the first row group of hospital 7, which must hold only that hospital
  and one scenario.

`rings-sample` prints its estimate without writing files. On 2026-12-09 it took 8.6 seconds for 50
SA1s, kept 80,920 pairs, and estimated 433,731 pairs and 46 seconds per scenario; the run kept
433,476 pairs in 38 to 42 seconds per scenario.

## Known limits

- The hospitals come from OSM until the Geoscience Australia hospital list has passed its licence
  check.
- The study polygon cuts through some SA1s. Their minutes cover only the Mesh Blocks inside it, and
  an SA1 none of whose Mesh Block points is inside has no value.
- A crossing counts as a way out when a road crosses the boundary, whether or not the road goes
  anywhere past it.
- Rings start from one point per SA1, so a large SA1's rings show the time from its most populated
  Mesh Block only.
- The roads are OSM of December 2026 and the closures stand for flooding in Yasi (February 2011),
  so the roads and the hazard are 15 years apart.
- The time is free-flow driving time with no traffic.

## Canberra 2003

`canberra-2003` is the burn area of the 18 January 2003 Canberra fires (`pattern/study/README.md`).
It differs from `yasi-2011` in these settings:

- **Region.** The ACT buffered by 1° (about 100 km), so the roads reach Queanbeyan, Yass, Goulburn
  and Cooma. Tiles take 7 seconds.
- **Origins.** 262 Mesh Blocks whose point on surface lies inside the burn area, in 97 SA1s, with
  12,808 Census 2021 usual residents. 113 of the Mesh Blocks have no persons.
- **Hospitals.** The 20 OSM hospitals inside the region nearest 149.05° E, 35.33° S, out to
  Batlow-Adelong. OSM tags some places that are not hospitals `amenity=hospital`, among them the
  Tresillian Queen Elizabeth II Family Centre and The CAPS Clinic in Canberra and the Bourke Street
  Health Service in Goulburn, and those are in the list. The nearest-hospital minutes of most of
  Weston Creek go to the first two.
- **Crossings.** 48 road crossings of the burn area's edge. The whole edge counts as land
  (`land_states` NSW and ACT).

The closures are not records of 2003; they show how the layer answers a closed road near the
suburbs that burned:

| id | Label | Closure |
| --- | --- | --- |
| `baseline` | No closures | none |
| `tuggeranong-parkway` | Tuggeranong Parkway closed, Cotter Road to Hindmarsh Drive | `exclude_polygons`: both carriageways of the Parkway between 35.3260° and 35.3305° S, buffered by about 12 m |
| `cotter-road` | Cotter Road closed, Streeton Drive to the Parkway | `exclude_polygons`: both carriageways of Cotter Road between 149.0555° and 149.0567° E, buffered by about 12 m |

Each closure polygon touches only the road it names, checked against the OSM ways of the region
extract on 2026-12-09. In that day's run the Parkway closure changes the nearest-hospital time of 4
Mesh Blocks and the time to get out of 3, and leaves 3 Mesh Blocks with no route: their points snap to
the closed road. The Cotter Road closure changes the nearest-hospital time of 152 Mesh Blocks and no
time to get out. The three parts took 54 seconds in all, with the service at 3.5 GiB at most, and
all 10 of 10 route checks matched in both parts.

The burn area of 2003 holds suburbs built since, such as Wright, Coombs and Denman Prospect, so the
Census 2021 persons inside it are not the people who lived there in 2003.
