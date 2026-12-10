# The Area Brief

One page, the Area Brief, draws ASGS Edition 4 with MapLibre GL over the release's SOP files. The
ArcGIS Maps SDK over the same SOP files is a second engine. The page compared nine display stacks
until 2026-12-06; the owner then locked in MapLibre and SOP (decision `lock-maplibre-sop`). The
MVT, MLT, GeoParquet and FlatGeobuf stacks are in git history before that change, and the
measurements below still show them. The page is the approved mock
(https://claude.ai/artifact/BFpTHXHN2PhpFJunMojhG7, a copy at
`/mnt/project-files/disaster-recovery-ui/area-brief-mocks.html` in the project files) over the
real KG and release. The design is https://claude.ai/artifact/QRYvQUH61heqMsM19rJ64r, test plan
step 5. pm project `spatial-kg-pattern`.

## Run it

From the repository root, on a machine where `just pattern::all` has run (release, index and
services up):

```sh
just pattern::stacks::image     # tool image: tippecanoe 2.78.0 (about 5 min)
just pattern::stacks::build     # map files from the release (see "What the build writes")
just pattern::stacks::web       # the page (pattern/stacks/web/dist); `web 1` adds ArcGIS
just pattern::stacks::demo      # http://127.0.0.1:3070
just pattern::stacks::measure   # timings per stack into this README (about 30 min)
```

`just pattern::stacks::all` runs the first four. The page needs the services of `just pattern::up`
(sqlib behind the front door on the `kg-pattern_default` network). Port 3070 serves everything:
the page, the release under `/data/`, the stack files under `/stacks/`, sqlib under `/api/`.

If Docker Hub refuses pulls (429), build the image through a mirror:
`cd pattern && docker/build-image.sh stacks/docker/stacks-tools.Dockerfile asgs-stacks-tools:local stacks --build-arg RUST_IMAGE=mirror.gcr.io/library/rust:1.91-bookworm`.

## The engines

The strip at the bottom of the page picks the engine. A change reloads the page with the same
view, search and selection, so first paint is measured cold each time.

| Engine | Boundaries come from | Cells come from |
| --- | --- | --- |
| MapLibre GL 6.17 | the release's `<level>.sop.parquet`, Esri's reader (`web/src/vendor/sop`), one GeoJSON source per level | `tiles/cells.mvt.pmtiles` |
| ArcGIS SDK 5.2.1 | the release's SOP files, `ParquetLayer` (pattern/web, unchanged) | the release's cell SOP files |

The ArcGIS engine has no statistics shading and no G-NAF address points. It is in the page only
when the page is built with `ARCGIS=1` (`just pattern::stacks::web 1`; decision
`arcgis-optional-build`). The default build is MapLibre only: 2.5 MB and 16 files in `web/dist`,
against 107 MB and about 840 files with ArcGIS, of which 88 MB are the SDK's assets. The ArcGIS build
takes `@arcgis/core` from `pattern/web/node_modules`; this package does not depend on it. In a
build without ArcGIS, `engine=arcgis` in the URL draws MapLibre, and `measure.mjs` skips the ArcGIS
stack.

"Data from" picks the origin: `Local` (loopback, no limit) or `Local, 50 ms 20 Mbit/s` (the
design's test link, emulated by the server). `Blob storage` appears when the server gets
`--blob <url>`, a base URL that holds `data/` and `stacks/`; the KG stays local.

The metrics at the right of the strip are the last values on this page: `paint` (load to the
first complete map), `draw` (last move to the complete map), `hits` (ids or counts arrived to the
styled map) and `read` (data bytes and requests of the last draw or hits). Bytes come from a
service worker (`web/public/sw.js`) that sees the fetches of the page and of its workers, so the
two engines are counted the same way. `Copy` puts every timing of the page on the clipboard as
JSON.

## The map adapter

The panel code calls one adapter (`web/src/adapter.ts`), as the mock defines it: `mount`,
`setBoundaries`, `setHits` (none, features as fid runs, or cells with counts), `setScope`,
`setSelection`, `setTool` and `on` (`view`, `click`, `draw`, `metrics`). Two helpers are added:
`view()` (box, zoom, level drawn) and `goTo(box)`. The ArcGIS adapter also gives `cellRes()`,
because the SDK picks the cell resolution from its own scale bands.

| File | What |
| --- | --- |
| `web/src/main.ts` | The Area Brief: search, facets, list, feature panel, strip |
| `web/src/kg.ts` | The KG calls (pattern/kg tools), with box and area range on each |
| `web/src/adapter.ts` | The adapter interface, level and cell bands, shapes |
| `web/src/maplibre/adapter.ts` | MapLibre: one style for every source; hits, scope and selection as feature-state |
| `web/src/maplibre/readers.ts`, `held.ts` | The SOP viewport reader, and the padded box and fid hash that let a pan skip the read |
| `web/src/arcgis/adapter.ts` | ArcGIS: wraps `pattern/web/src/arcgis-map.ts` |
| `web/src/tour.ts`, `web/src/tutorials.ts` | Tours (ported from wrybill's `tour.ts`): the overview on a first load, and the Tutorials menu at the top right |
| `web/src/metrics.ts`, `web/public/sw.js` | Step timer and the byte counter |
| `web/src/vendor/sop` | Esri's SOP MapLibre reader at 800b247 (Apache-2.0), with the fid added |

The page reuses `pattern/web/src` (registry, id set, sqlib client rows, ArcGIS map) without changes.

## What the screen does

- **Search.** One box. Text with a letter searches names, each word a prefix. Digits only match
  one whole code (an SA1 or Mesh Block code, for example); there is no code typeahead. SA1 and
  Mesh Block labels are digits, so text never matches them, and they still appear in counts,
  lists and on the map. Suggestions show seven names with type and code.
- **Area.** One area is in force: the map view (the default; each move re-counts), a named area
  ("Look inside" on a feature, or a child count), or a drawn box, radius or polygon. A drawn
  radius or polygon filters by its bounding box: the KG takes a box only (gap 3 below).
- **Facets and stats.** Type, change since Edition 3 and area in km², each counted sideways by
  `features-facet`. The feature panel gives area and children per type from `features-facet`.
- **Map hits.** With a search or a facet ticked, the map styles the hits of the drawn level in
  the view. Above the budget (`budget=`, default 20,000 hits in view), or where the level is not
  drawn at the zoom, it colours rHEALPix cells by count (five quantile classes).
- **Feature panel.** Name, code, parents, look inside, zoom to, copy IRI, RDF Turtle download, and
  provenance from `prov.json`, read when the section opens.
- **Tours.** The overview tour starts on a first load and is marked seen in localStorage when it
  ends; Escape or End tour ends any tour. The Tutorials menu lists one short tour per feature, most
  important first: the hazard study, search, a drawn study area, travel time, provenance, and the
  queries that run. A tutorial clicks the page's own controls to show each step.

## What the build writes

`just pattern::stacks::build` reads `$PATTERN_DATA/release/ed4-pattern-1` and writes
`$PATTERN_DATA/stacks/ed4-pattern-1`:

| File | What |
| --- | --- |
| `tiles/cells.mvt.pmtiles` | All cells per resolution in its zoom band (`cells`), and the SA1 and Mesh Block overviews with counts (`ov-sa1`, `ov-mb`) |
| `stacks.json` | Files with bytes and SHA-256; the zoom from which each level is drawn; zoom bands; tools; step times |
| `gnaf/` | The G-NAF records and points (`just pattern::gnaf display`) |
| `stats/` | The statistics display files (`just pattern::stats display`) |

## Blob storage and Front Door

`azure/` holds a Bicep template and an upload script that put the release and stack files in Azure
Blob Storage, with Front Door Standard as an option. The benchmark and the page then read the map
files from there (`--blob <url>`), and the KG stays local. See [azure/README.md](azure/README.md).

## Measurements

`just pattern::stacks::measure` runs `measure/measure.mjs`: for each stack, three fresh headless
Chromium runs (SwiftShader, in the Playwright image) over the emulated link. Each run paints
Australia, moves through six views (Sydney region, a pan, Parramatta at Mesh Block zoom, a pan,
Melbourne at SA1 zoom, a jump to Perth) and runs three searches (text "north" over Australia, all
Mesh Blocks in inner Melbourne, and all Mesh Blocks in the Sydney region, which is over the hit
budget and draws cells). `measure/render.mjs` writes the tables below from
`measure/results.json`. Do not edit them by hand. `just pattern::stacks::measure 3 arcgis/sop` measures one stack again and keeps the results of the others.

<!-- generated:measure -->
Measured 2026-11-23 13:15 UTC, release `ed4-pattern-1`, Chromium 153.0.8010.12, 3 runs per stack (medians), origin `link` (50 ms per request, 20 Mbit/s shared), 12 CPUs, WebGL ANGLE (AMD, AMD Ryzen 5 7600 6-Core Processor (radeonsi raphael_mendocino ACO), OpenGL ES 3.2). Each run is a fresh browser with a cold cache. Bytes are what the counting service worker saw: release files, stack files and KG answers.

| stack | first paint | data before paint | code before paint | view draw, median of path | slowest view | data for the path | heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| maplibre/mvt | 968 ms | 204 KB | 148 KB | 385 ms | 959 ms | 3.32 MB | 53 MB |
| maplibre/mlt | 887 ms | 184 KB | 148 KB | 335 ms | 810 ms | 2.31 MB | 97 MB |
| maplibre/sop | 1.65 s | 2.19 MB | 148 KB | 29 ms | 1.70 s | 6.56 MB | 47 MB |
| maplibre/parquet/hilbert | 3.95 s | 2.55 MB | 148 KB | 2.13 s | 6.09 s | 18.48 MB | 424 MB |
| maplibre/parquet/parent | 3.95 s | 2.55 MB | 148 KB | 3.92 s | 7.91 s | 36.01 MB | 794 MB |
| maplibre/fgb | 2.92 s | 5.08 MB | 148 KB | 1.94 s | 4.67 s | 30.81 MB | 60 MB |
| arcgis/sop | 1.75 s | 611 KB | 3.10 MB | 525 ms | 4.57 s | 22.44 MB | 497 MB |
| arcgis/parquet/hilbert | 2.37 s | 2.31 MB | 3.10 MB | 371 ms | 12.51 s | 41.63 MB | 100 MB |
| arcgis/parquet/parent | 2.25 s | 2.31 MB | 3.10 MB | 371 ms | 12.61 s | 42.18 MB | 101 MB |

View draw per step: from the move to the first complete frame (MapLibre `idle`, ArcGIS view not updating). Data per step in brackets.

| stack | sydney-region | sydney-pan-east | parramatta-mb | parramatta-pan | melbourne-sa1 | perth-jump |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| maplibre/mvt | 450 ms (501 KB) | 19 ms (0 KB) | 409 ms (351 KB) | 186 ms (179 KB) | 959 ms (1.58 MB) | 385 ms (704 KB) |
| maplibre/mlt | 412 ms (396 KB) | 18 ms (0 KB) | 391 ms (243 KB) | 179 ms (128 KB) | 810 ms (1.07 MB) | 335 ms (479 KB) |
| maplibre/sop | 597 ms (1.65 MB) | 29 ms (0 KB) | 1.70 s (4.90 MB) | 71 ms (0 KB) | 26 ms (0 KB) | 22 ms (0 KB) |
| maplibre/parquet/hilbert | 3.91 s (5.69 MB) | 294 ms (0 KB) | 2.13 s (2.28 MB) | 373 ms (133 KB) | 6.09 s (6.61 MB) | 2.31 s (3.77 MB) |
| maplibre/parquet/parent | 5.58 s (8.48 MB) | 426 ms (0 KB) | 7.91 s (11.21 MB) | 1.53 s (610 KB) | 7.89 s (9.12 MB) | 3.92 s (6.60 MB) |
| maplibre/fgb | 2.46 s (5.49 MB) | 1.20 s (2.54 MB) | 2.56 s (5.75 MB) | 1.38 s (2.67 MB) | 4.67 s (10.30 MB) | 1.94 s (4.06 MB) |
| arcgis/sop | 1.98 s (3.49 MB) | 371 ms (0 KB) | 4.57 s (13.26 MB) | 371 ms (0 KB) | 2.49 s (4.97 MB) | 525 ms (721 KB) |
| arcgis/parquet/hilbert | 2.16 s (3.43 MB) | 371 ms (0 KB) | 12.51 s (28.51 MB) | 371 ms (0 KB) | 4.67 s (9.70 MB) | 371 ms (0 KB) |
| arcgis/parquet/parent | 2.28 s (3.51 MB) | 371 ms (0 KB) | 12.61 s (29.06 MB) | 371 ms (0 KB) | 4.58 s (9.61 MB) | 371 ms (0 KB) |

Hits: from the ids or counts arriving to the first complete frame with the hits styled. The KG time (all calls of the search) is apart.

| stack | text-north, Australia | mb, Melbourne |
| --- | ---: | ---: |
| maplibre/mvt | 56 ms, features 17, KG 298 ms | 205 ms, features 7,053, KG 475 ms |
| maplibre/mlt | 74 ms, features 17, KG 302 ms | 195 ms, features 7,053, KG 453 ms |
| maplibre/sop | 61 ms, features 17, KG 304 ms | 27 ms, features 7,053, KG 503 ms |
| maplibre/parquet/hilbert | 41 ms, features 17, KG 298 ms | 212 ms, features 7,053, KG 435 ms |
| maplibre/parquet/parent | 47 ms, features 17, KG 300 ms | 226 ms, features 7,053, KG 425 ms |
| maplibre/fgb | 48 ms, features 17, KG 301 ms | 172 ms, features 7,053, KG 438 ms |
| arcgis/sop | 236 ms, features 17, KG 313 ms | 1.11 s, features 7,326, KG 446 ms |
| arcgis/parquet/hilbert | 98 ms, features 17, KG 311 ms | 516 ms, features 7,326, KG 464 ms |
| arcgis/parquet/parent | 100 ms, features 17, KG 304 ms | 417 ms, features 7,326, KG 448 ms |
<!-- /generated -->

### Read from blob storage

The same path on monstera's GPU, with the release and stack files read straight from the public
container `stacks` of storage account `asgsstackszospa5otibrxw` (Australia East) and the KG local.
`just pattern::stacks::measure-gpu <blob url> "Blob storage" <stacks> 3 measure/results-gpu-blob-monstera.json`
wrote `measure/results-gpu-blob-monstera.json`; `node measure/render.mjs <that file>` prints these
tables.

Measured 2026-11-25 05:05 UTC, release `ed4-pattern-1`, Chromium 153.0.8010.12, 3 runs per stack (medians), origin `blob`, 12 CPUs, WebGL ANGLE (AMD, AMD Ryzen 5 7600 6-Core Processor (radeonsi raphael_mendocino ACO), OpenGL ES 3.2). Each run is a fresh browser with a cold cache. Bytes are what the counting service worker saw: release files, stack files and KG answers.

| stack | first paint | data before paint | code before paint | view draw, median of path | slowest view | data for the path | heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| maplibre/mvt | 977 ms | 204 KB | 148 KB | 354 ms | 622 ms | 3.32 MB | 54 MB |
| maplibre/mlt | 923 ms | 184 KB | 148 KB | 266 ms | 615 ms | 2.32 MB | 118 MB |
| maplibre/sop | 1.37 s | 2.19 MB | 148 KB | 109 ms | 494 ms | 7.30 MB | 71 MB |
| maplibre/parquet/hilbert | 2.48 s | 2.55 MB | 148 KB | 940 ms | 2.83 s | 18.48 MB | 620 MB |
| maplibre/parquet/parent | 2.54 s | 2.55 MB | 148 KB | 1.67 s | 3.58 s | 36.01 MB | 963 MB |
| maplibre/fgb | 1.46 s | 5.08 MB | 148 KB | 540 ms | 979 ms | 30.80 MB | 71 MB |
| arcgis/sop | 1.58 s | 611 KB | 3.10 MB | 371 ms | 1.46 s | 22.29 MB | 544 MB |
| arcgis/parquet/hilbert | 1.62 s | 2.31 MB | 3.10 MB | 371 ms | 3.22 s | 41.63 MB | 120 MB |
| arcgis/parquet/parent | 1.58 s | 2.31 MB | 3.10 MB | 371 ms | 3.19 s | 42.18 MB | 116 MB |

View draw per step: from the move to the first complete frame (MapLibre `idle`, ArcGIS view not updating). Data per step in brackets.

| stack | sydney-region | sydney-pan-east | parramatta-mb | parramatta-pan | melbourne-sa1 | perth-jump |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| maplibre/mvt | 416 ms (508 KB) | 12 ms (0 KB) | 354 ms (351 KB) | 146 ms (179 KB) | 622 ms (1.58 MB) | 370 ms (704 KB) |
| maplibre/mlt | 288 ms (404 KB) | 17 ms (0 KB) | 266 ms (243 KB) | 116 ms (128 KB) | 615 ms (1.07 MB) | 286 ms (479 KB) |
| maplibre/sop | 149 ms (1.65 MB) | 35 ms (7 KB) | 494 ms (3.90 MB) | 109 ms (949 KB) | 32 ms (0 KB) | 264 ms (715 KB) |
| maplibre/parquet/hilbert | 1.52 s (5.69 MB) | 281 ms (0 KB) | 1.01 s (2.28 MB) | 321 ms (133 KB) | 2.83 s (6.61 MB) | 940 ms (3.77 MB) |
| maplibre/parquet/parent | 2.27 s (8.48 MB) | 644 ms (0 KB) | 3.31 s (11.21 MB) | 1.55 s (610 KB) | 3.58 s (9.12 MB) | 1.67 s (6.60 MB) |
| maplibre/fgb | 699 ms (5.49 MB) | 243 ms (2.54 MB) | 564 ms (5.75 MB) | 431 ms (2.67 MB) | 979 ms (10.30 MB) | 540 ms (4.06 MB) |
| arcgis/sop | 1.16 s (3.49 MB) | 371 ms (0 KB) | 1.46 s (13.23 MB) | 371 ms (0 KB) | 1.45 s (4.85 MB) | 371 ms (721 KB) |
| arcgis/parquet/hilbert | 1.01 s (3.43 MB) | 371 ms (0 KB) | 3.22 s (28.51 MB) | 371 ms (0 KB) | 1.39 s (9.70 MB) | 371 ms (0 KB) |
| arcgis/parquet/parent | 1.00 s (3.51 MB) | 371 ms (0 KB) | 3.19 s (29.06 MB) | 371 ms (0 KB) | 1.47 s (9.61 MB) | 371 ms (0 KB) |

Hits: from the ids or counts arriving to the first complete frame with the hits styled. The KG time (all calls of the search) is apart.

| stack | text-north, Australia | mb, Melbourne | mb, Sydney region |
| --- | ---: | ---: | ---: |
| maplibre/mvt | 75 ms, features 17, KG 135 ms | 250 ms, features 7,053, KG 211 ms | 28 ms, cells 58,523, KG 325 ms |
| maplibre/mlt | 77 ms, features 17, KG 114 ms | 236 ms, features 7,053, KG 172 ms | 32 ms, cells 58,523, KG 313 ms |
| maplibre/sop | 49 ms, features 17, KG 102 ms | 194 ms, features 7,053, KG 177 ms | 39 ms, cells 58,523, KG 240 ms |
| maplibre/parquet/hilbert | 40 ms, features 17, KG 96 ms | 250 ms, features 7,053, KG 192 ms | 36 ms, cells 58,523, KG 231 ms |
| maplibre/parquet/parent | 47 ms, features 17, KG 113 ms | 304 ms, features 7,053, KG 208 ms | 42 ms, cells 58,523, KG 263 ms |
| maplibre/fgb | 43 ms, features 17, KG 127 ms | 190 ms, features 7,053, KG 163 ms | 44 ms, cells 58,523, KG 258 ms |
| arcgis/sop | 237 ms, features 17, KG 94 ms | 1.08 s, features 7,326, KG 150 ms | 601 ms, cells 58,880, KG 251 ms |
| arcgis/parquet/hilbert | 100 ms, features 17, KG 94 ms | 418 ms, features 7,326, KG 141 ms | 577 ms, cells 58,880, KG 240 ms |
| arcgis/parquet/parent | 102 ms, features 17, KG 89 ms | 419 ms, features 7,326, KG 128 ms | 565 ms, cells 58,880, KG 226 ms |

Until 2026-11-25 the MapLibre MVT and MLT stacks drew no hits: the tiles carry the fid as the
feature id, and the source's `promoteId: "fid"` replaced it with a property the tiles do not
have. The MVT and MLT rows of the blob tables were measured again after the fix; the MVT and MLT
hit times in the emulated-link tables above them come from before it, and time a hit pass that
styled nothing.

## Benchmarks and the ratchet

A ratchet fails a check when a step of the page got slower or heavier than a recorded baseline.
The baseline only tightens: `--update` keeps, per value, the lower of the baseline and the new run.

| Recipe | What it checks | Baseline |
| --- | --- | --- |
| `just pattern::stacks::ratchet-bundle` | gzip bytes of what the page loads before the map draws: `index.html`, the entry script and stylesheet, the MapLibre adapter chunk and worker. Limit: baseline + 2 % | `measure/baselines/bundle.json` |
| `just pattern::stacks::bench` then `just pattern::stacks::ratchet` | per stack and step, the median of 3 runs of ms, data bytes and requests (`measure/measure.mjs` along `measure/paths/act-tas.json`). Limits: ms × 1.35 + 60 ms, bytes × 1.05 + 4 KB, requests + 2. A failed run or page error fails it | `measure/baselines/act-tas-link-swiftshader-4cpu.json` |
| `npm test` in `web/` | the pan cache (`web/src/maplibre/held.ts`) | none |

The step baseline belongs to one machine class: headless Chromium on SwiftShader, 4 CPUs, the
emulated link (50 ms per request, 20 Mbit/s). On another machine, record its own baseline with
`flags=--reset` and give the file the machine's name. Use `--reset` also for a change that is meant
to cost more, and say why in the commit.

The step baseline comes from a small release, so that a cloud session can build it in about 40
minutes: the ACT and Tasmania only (19,876 Mesh Blocks, 595,132 G-NAF addresses).

1. `just pattern::build sources`, then `python3 -I pattern/stacks/measure/slice-sources.py $PATTERN_DATA/sources 6 8`.
2. `just pattern::build`, `STATES="ACT TAS" just pattern::gnaf`, `just pattern::index`, `just pattern::up`.
   The verify step runs `sop validate` on each of about 60 files (over 10 minutes on 4 CPUs). For a
   bench release it can be skipped: build the steps up to `manifest`, then write `READY` by hand.
3. `just pattern::stacks::build`, then `STATES="ACT TAS" just pattern::gnaf display` (G-NAF points for the page).
4. `just pattern::stacks::web`, `just pattern::stacks::bench`, `just pattern::stacks::ratchet`.

The statistics release is not in the slice, so the page reports `statistics:` errors; the ratchet
recipe ignores them. `measure.mjs --path` takes the path file: start view, views, searches, address
views and hit budget. The address steps open the address list and time each move to the first
idle map after the points draw (`ms`), and to the last points draw (`settledMs`).

### Results on the slice, 2026-12-06

Medians of 3 runs, the emulated link, before and after the changes of that day (commits
`perf(web)`): `measure/results-act-tas-before.json` and `measure/results-act-tas.json`. The
MVT, GeoParquet and FlatGeobuf columns are stacks removed later that day; the ratchet baseline
now holds the MapLibre and SOP values only.

| Step | MVT | SOP | GeoParquet, Hilbert | FlatGeobuf |
| --- | ---: | ---: | ---: | ---: |
| Pan, Canberra region | 11 → 7 ms | 902 → 15 ms | 319 → 12 ms | 916 → 10 ms |
| Pan, Belconnen Mesh Blocks | 16 → 8 ms | 396 → 7 ms | 619 → 14 ms | 921 → 6 ms |
| Addresses, Civic at zoom 15 | 4.48 → 2.93 s | 5.70 → 4.03 s | 4.35 → 2.53 s | 4.61 → 2.70 s |
| Addresses, pan at Civic | 3.73 → 0.57 s | 4.10 → 0.61 s | 4.09 → 0.59 s | 4.36 → 0.65 s |
| Addresses, pan in the inner north | 5.91 → 0.69 s | 6.39 → 0.67 s | 6.48 → 0.76 s | 6.64 → 0.63 s |
| Entry script before the map, gzip | 258 → 128 KB | same | same | same |

The cost: an untiled stack reads a quarter of the view beyond each edge. Belconnen Mesh Blocks
read 2.17 MB instead of 1.50 MB with FlatGeobuf (1.57 s against 1.22 s), and 2.97 MB instead of
2.76 MB with GeoParquet. Steps not in the table changed by less than the run-to-run spread.

## Gaps in the KG tools

From the mock's table, still open:

1. A name-only index field. The page works around it (above), but `features-query` with no layer
   still matches code prefixes for digits.
2. A dataset facet, once a second dataset exists.
3. A geometry filter (radius, polygon). The filter takes a box only.
4. Boundary downloads as GeoJSON, GeoParquet and FlatGeobuf (the "Design repeatable spatial KG
   pattern" thread works on these). The page offers RDF Turtle and a CSV of the listed rows.

## Not checked

- A CDN. Front Door is in `azure/main.bicep` but not deployed; the blob run reads the storage
  account directly.
- Firefox and Safari.
- The byte counter includes the KG answers in "data", and starts at the page's first script, so
  the HTML page itself is not counted.
