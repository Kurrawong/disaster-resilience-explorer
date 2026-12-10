# Client modules

The modules in `src/` are the client code the Area Brief (`../stacks/web`) imports: the layer
registry, fid sets, the sqlib tool client, downloads, and the ArcGIS layer code. The ArcGIS page
that was here (port 3060), its demo server and its measurement harness were removed on
2026-11-25, when the Area Brief became the one page; `git log -- pattern/web/src/main.ts` finds
them. The measurements and findings below were made on that page and still describe the ArcGIS
SOP stack.

The page drew ASGS Edition 4 from Spatially Optimized
Parquet (SOP) files over HTTP range requests with the ArcGIS Maps SDK for JavaScript
(@arcgis/core 5.2.1), searches through the sqlib tools of `../kg`, and colours hits by feature id
(fid). Design: https://claude.ai/artifact/QRYvQUH61heqMsM19rJ64r (draft 5), parts "Display of all
features after a filter", "The id border" and "DGGS"; requirements R4 to R6; criteria S1, S2, S5,
S6, S12 and S15.

## How it works

| Module | SDK | What |
| --- | --- | --- |
| `src/layer-registry.ts` | no | Levels, files and scale bands from `manifest.json`; the cell resolution for a view |
| `src/id-set.ts` | no | fids as sorted runs; from the TSV of `features-fids`; where clauses |
| `src/search-client.ts`, `src/sqlib-client.ts` | no | The seven kg tools behind one interface |
| `src/download.ts` | no | Full-resolution polygons of a fid set from `<level>.parquet`, as GeoJSON (hyparquet) |
| `src/arcgis-map.ts` | yes | Parquet layers, cell colouring, hit styling |

The Area Brief's MapLibre adapter reuses the rows marked no.

- **Layers.** Each level is a `ParquetLayer` on `<level>.sop.parquet` with `outFields: ["fid"]`.
  SA1 is drawn from 1:2,000,000 in and Mesh Blocks from 1:500,000 in. Below that, the level's
  `cells-<level>-r<res>.sop.parquet` overview is drawn, one resolution per scale band: the finest
  whose cells are at least 6 px across. The state outline is drawn at every scale.
- **Regimes.** After a search, and after each pan or zoom, the page asks `pattern-search` with the
  view's bbox for the hit count in view. Over the budget, or when the level's detail is not drawn
  at this scale, it asks `pattern-cell-counts` for the view and colours `cells-r<res>.sop.parquet`
  with a unique-value renderer: five quantile classes, each a group of cell ids. Otherwise it asks
  `pattern-viewport-fids` (TSV), folds the fids into runs, and styles the hits.
- **Hit styling.** The default is a `featureEffect` whose filter is one flat `fid IN (...)` list
  of the hits in view; non-hits are grey and faint. The hit renderer is set once per layer, and
  later changes touch only the effect. `hl=filter` uses a layer view filter (non-hits hidden),
  `hl=highlight` calls `layerView.highlight()` with a `FeatureFilter`, and `hl=breaks` sets a
  class-breaks renderer on `fid` with one break per run. `hl=effect-ranges` and
  `hl=filter-ranges` write the runs as `(fid >= a AND fid <= b) OR ...` instead.
- **Cells.** The search-count cell layers are added on the first search, and the one for the
  current scale starts reading while the graph counts.
- **Click.** A hit test on the level's layer gives the fid; `pattern-feature` gives attributes,
  bbox, parents and ancestors for the popup; the provenance rows come from the release's
  `prov.json`, fetched once. A result-list click zooms to the bbox
  from `pattern-feature`. No WKT is asked for.
- **Download.** The Download button beside the match count asks `pattern-viewport-fids` for
  every hit of the search over the whole globe (budget 500,000), then reads `<level>.parquet` with
  hyparquet. Row i of that file is fid i in row groups of 1,000, so the reader fetches only the
  row groups that hold a hit, one range per group. It saves one GeoJSON file with `fid`, `code`,
  `label` and `parent` per feature, in GDA2020 lon/lat. Hits with no geometry are left out, so
  all SA2s give 2,552 features of 2,571. Measured in headless Chromium against the local
  release: 9 states, 51 MB, 4.0 s; all SA2s, 123 MB, 13.9 s. One SA2 row group is about 23 MB,
  so a single scattered hit costs that read.

## Measurements

The tables below came from SwiftShader in a cloud container with no GPU, measured on the removed
page with its harness (`measure/measure.mjs`, `measure/render.mjs`, now only in git history). The
Area Brief's harness, `just pattern::stacks::measure`, measures the same ArcGIS SOP stack today.

Each run was a fresh headless Chromium against `serve/range-server.mjs`, which served the page,
the release files and sqlib over one emulated link: one 50 ms round trip per request and one
20 Mbit/s budget shared by all responses. The page and SDK code is gzipped and cacheable, as a
static host serves it; data is never cached. Times come from the page's marks and from the
screencast: a frame is "visible" when its map ink is within 3 % of the settled frame's.

The tables were generated from `measure/results.json` and are kept as they were.

<!-- generated:measure -->
Measured 2026-11-22 16:51 and 2026-11-22 17:52 UTC, release `ed4-pattern-1`, @arcgis/core 5.2.1, chromium 157.0.8103.78, headless with SwiftShader on 4 CPUs, link emulated at 50 ms round trip and 20 Mbit/s, cold cache, medians of 3 runs. Acceptable is twice the target (my choice; the design gives targets only).

| id | criterion | target | acceptable | measured | grade | note |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | first map paint, cold cache | < 1.5 s | < 3.0 s | 4.68 s | miss | 3 runs; complete 6.43 s |
| S1 | bytes before first paint, all | < 1 MB | < 2 MB | 2.34 MB | miss | page and SDK code 1.76 MB gzip |
| S1 | bytes before first paint, data only | < 1 MB | < 2 MB | 581 KB | target | release files read by range requests |
| S2 | pan, new data drawn (SDK idle), p95 | < 300 ms | < 600 ms | 15.32 s | miss | 16 pans per run at mb detail; ink settled p95 11.37 s |
| S2 | zoom, new data drawn (SDK idle), p95 | < 300 ms | < 600 ms | 6.21 s | miss | 4 zooms per run; ink settled p95 3.65 s |
| S2 (s32) | pan to a new area, visible | ≤ 2.0 s | ≤ 4.0 s | 5.67 s | miss | Sydney to Perth; SDK idle 6.13 s |
| S5 | hits styled after ids arrive, loaded view | < 200 ms | < 400 ms | 1.29 s median, 5.20 s worst | miss | 19 views per run; colour first visible after 678 ms (median); graded on the worst |
| S6 | every hit visible, zoom 0 to max | 0 views missing hits | 0 | 6 of 25 views | miss | shown = hit features drawn, or the counts of drawn cells in view |
| S12 | JS heap, worst run | < 300 MB | < 600 MB | 97.58 MB | target | main thread only; the SDK's workers are not in it |
| S15 | cell display, whole country, mb | < 500 ms | < 1.0 s | 4.55 s | miss | 2,885 cells at r5, 374,645 hits |
| S15 | cell display, whole country, sa1 | < 500 ms | < 1.0 s | 4.28 s | miss | 1,491 cells at r5, 63,431 hits |

Bytes read per view, by file (run 1):

| view | file | bytes read | file size | share of file |
| --- | --- | ---: | ---: | ---: |
| whole country, first load (S1) | `sa2.sop.parquet` | 277 KB | 90.91 MB | 0.31 % |
| whole country, first load (S1) | `ste.sop.parquet` | 271 KB | 37.10 MB | 0.73 % |
| whole country, first load (S1) | sqlib responses | 0 KB | | |
| one pan at mb detail (median step) | sqlib responses | 0 KB | | |
| jump to a new area | `mb.sop.parquet` | 2.62 MB | 408.05 MB | 0.64 % |
| jump to a new area | sqlib responses | 0 KB | | |
| cell counts, mb, whole country | `cells-mb-r4.sop.parquet` | 68 KB | 68 KB | 100.00 % |
| cell counts, mb, whole country | `cells-mb-r5.sop.parquet` | 269 KB | 269 KB | 100.00 % |
| cell counts, mb, whole country | `cells-mb-r6.sop.parquet` | 117 KB | 969 KB | 12.12 % |
| cell counts, mb, whole country | `cells-mb-r7.sop.parquet` | 68 KB | 2.75 MB | 2.45 % |
| cell counts, mb, whole country | `cells-mb-r8.sop.parquet` | 95 KB | 5.47 MB | 1.73 % |
| cell counts, mb, whole country | `cells-r5.sop.parquet` | 273 KB | 273 KB | 100.00 % |
| cell counts, mb, whole country | `cells-r6.sop.parquet` | 70 KB | 987 KB | 7.05 % |
| cell counts, mb, whole country | `cells-r7.sop.parquet` | 109 KB | 2.86 MB | 3.81 % |
| cell counts, mb, whole country | `cells-r8.sop.parquet` | 89 KB | 5.79 MB | 1.54 % |
| cell counts, mb, whole country | `mb.sop.parquet` | 93 KB | 408.05 MB | 0.02 % |
| cell counts, mb, whole country | sqlib responses | 431 KB | | |
| cell counts, sa1, whole country | `cells-sa1-r4.sop.parquet` | 53 KB | 53 KB | 100.00 % |
| cell counts, sa1, whole country | `cells-sa1-r5.sop.parquet` | 151 KB | 151 KB | 100.00 % |
| cell counts, sa1, whole country | `cells-sa1-r6.sop.parquet` | 117 KB | 379 KB | 30.92 % |
| cell counts, sa1, whole country | `cells-sa1-r7.sop.parquet` | 69 KB | 790 KB | 8.70 % |
| cell counts, sa1, whole country | `cells-sa1-r8.sop.parquet` | 97 KB | 1.67 MB | 5.81 % |
| cell counts, sa1, whole country | `sa1.sop.parquet` | 100 KB | 195.66 MB | 0.05 % |
| cell counts, sa1, whole country | sqlib responses | 242 KB | | |

Every hit visible (S6), run 1. In view is the graph's count of hits that intersect the view; shown is the hit features the map draws in the view (highlight) or the sum of the counts of the drawn cells that intersect the view (cells).

| filter | zoom | scale | regime | in view | shown | move → drawn | ids → styled, loaded view | counts → drawn |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| sa2-nsw | 0 | 1:24,344,091 | highlight, 17 runs | 667 | 667 | 13.34 s | 1.10 s | n/a |
| sa2-nsw | 1 | 1:6,922,254 | highlight, 17 runs | 666 | 666 | 38.10 s | 1.43 s | n/a |
| sa2-nsw | 2 | 1:437,206 | highlight, 7 runs | 367 | 367 | 10.85 s | 1.13 s | n/a |
| sa2-nsw | 3 | 1:151,201 | highlight, 12 runs | 217 | 217 | 16.63 s | 1.18 s | n/a |
| sa2-nsw | 4 | 1:40,320 | highlight, 8 runs | 39 | 39 | 13.87 s | 511 ms | n/a |
| sa2-text-north | 0 | 1:24,344,091 | highlight, 161 runs | 192 | 192 | 3.25 s | 1.18 s | n/a |
| sa2-text-north | 1 | 1:6,922,254 | highlight, 124 runs | 151 | 151 | 35.95 s | 1.66 s | n/a |
| sa2-text-north | 2 | 1:437,206 | highlight, 35 runs | 41 | 41 | 9.36 s | 1.13 s | n/a |
| sa2-text-north | 3 | 1:151,201 | highlight, 26 runs | 30 | 30 | 17.81 s | 1.18 s | n/a |
| sa2-text-north | 4 | 1:40,320 | highlight, 4 runs | 4 | 4 | 11.48 s | 537 ms | n/a |
| sa1-all | 0 | 1:24,344,091 | aggregate r5 | 63,440 | 63,440 | 9.01 s | n/a | 7.33 s |
| sa1-all | 1 | 1:6,922,254 | aggregate r6 | 44,750 | 44,739 | 10.65 s | n/a | 9.66 s |
| sa1-all | 2 | 1:437,206 | highlight, 18 runs | 11,566 | 11,566 | 13.81 s | 2.88 s | n/a |
| sa1-all | 3 | 1:151,201 | highlight, 77 runs | 6,422 | 6,420 | 27.32 s | 3.01 s | n/a |
| sa1-all | 4 | 1:40,320 | highlight, 29 runs | 866 | 866 | 24.89 s | 996 ms | n/a |
| mb-vic | 0 | 1:24,344,091 | aggregate r5 | 91,332 | 91,332 | 7.49 s | n/a | 6.01 s |
| mb-vic | 1 | 1:4,737,643 | aggregate r6 | 91,332 | 91,332 | 8.38 s | n/a | 7.26 s |
| mb-vic | 2 | 1:403,204 | highlight, 72 runs | 55,114 | 55,111 | 64.81 s | 4.43 s | n/a |
| mb-vic | 3 | 1:126,001 | highlight, 120 runs | 18,733 | 18,708 | 44.33 s | 2.60 s | n/a |
| mb-vic | 4 | 1:30,621 | highlight, 51 runs | 2,339 | 2,337 | 17.53 s | 1.55 s | n/a |
| mb-new | 0 | 1:24,344,091 | aggregate r5 | 8,889 | 8,889 | 5.40 s | n/a | 4.23 s |
| mb-new | 1 | 1:4,737,643 | aggregate r6 | 4,643 | 4,643 | 5.70 s | n/a | 4.75 s |
| mb-new | 2 | 1:403,204 | highlight, 644 runs | 2,177 | 2,177 | n/a | 4.59 s | n/a |
| mb-new | 3 | 1:126,001 | highlight, 196 runs | 337 | 336 | 61.54 s | 3.29 s | n/a |
| mb-new | 4 | 1:30,621 | highlight, 80 runs | 126 | 126 | 22.06 s | 1.66 s | n/a |

Hit styling against the number of fid runs, layer `mb` (374,803 features), runs of 3 fids spread over the layer, one run, unthrottled. Cells: from the ids arriving to the first frame with the final hit colour; "(idle)" where no hit was in view, so the time is to the SDK going idle; "fail" gives the error. "Not run" follows a failure.

| method | 1 runs | 10 runs | 100 runs | 1,000 runs | 3,000 runs | 10,000 runs | 30,000 runs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| featureEffect, fid IN list | 2.63 s (idle) | 1.97 s (idle) | 1.25 s | 1.40 s | 1.52 s | 1.91 s | 2.07 s |
| layer view filter, fid IN list | 1.19 s (idle) | 1.16 s (idle) | 586 ms | 661 ms | 1.35 s | 865 ms | 1.47 s |
| layerView.highlight, fid IN list | 5.92 s (idle) | 5.91 s (idle) | 1.58 s | 1.65 s | 1.74 s | 1.79 s | 2.25 s |
| class breaks on fid, one per run | 21.70 s (idle) | 22.16 s (idle) | 21.24 s | 21.31 s | 21.18 s | 21.14 s | 45.54 s |
| featureEffect, OR of fid ranges | 3.28 s (idle) | 3.04 s (idle) | 2.16 s | fail: no answer within 120 s | not run | not run | not run |
| layer view filter, OR of fid ranges | 1.18 s (idle) | 1.18 s (idle) | 1.65 s | fail: no answer within 120 s | not run | not run | not run |
<!-- /generated -->

## What was found

These are from runs outside the graded matrix, on 2026-11-22, unless the table above has them.
Each names its source.

- **A long OR of fid ranges does not finish on a large layer.** On `mb.sop.parquet` (374,803
  features, Sydney view), a featureEffect, layer view filter or `layerView.highlight()` whose where
  was 1,000 terms `(fid >= a AND fid <= b) OR ...` gave no result within 120 s. 100 terms took
  2.4 to 4.7 s. No data was read while it waited, so the cost is evaluation, not I/O. On
  `sa2.sop.parquet` (2,552 features) 30,000 terms took 1.2 s, so the cost grows with features
  times terms. (Where table, `-ranges` rows.)
- **A flat `fid IN (...)` list scales.** The same hit sets as one IN list of every fid drew in
  1.4 to 2.0 s with featureEffect and 0.6 to 1.4 s with a layer view filter, from 300 to 90,000
  fids. It is the default. (Where table.)
- **Class breaks on `fid`** (one break per run, "an attribute the SDK can test") draw any number of
  runs correctly, but every change is a renderer change, and the SDK processes the layer again:
  25 to 53 s on Mesh Blocks. A renderer change costs this for every method, so the page sets the
  hit renderer once per layer and then changes only the effect or filter.
- **Styling has a fixed cost per change.** On 9 states, featureEffect took 0.7 s and a filter 1.2 s
  to go idle. S5's 200 ms is not reachable with SwiftShader on this machine. A real GPU was not
  tested.
- **zstd is refused.** `ParquetLayer` in 5.2.1 loads only uncompressed, snappy and gzip parquet
  ("Compression codec zstd is unsupported"). pattern-build writes every map file with snappy.
- **A unique-value renderer for one field takes flat values.** `uniqueValueGroups` classes with
  `values: [["R785"]]` drew nothing, with no error; `values: ["R785"]` draws.
- **First paint is SDK start-up.** Before first paint the page reads 0.55 MB of release data
  (0.73 % of `ste.sop.parquet`, 0.31 % of `sa2.sop.parquet`) and 1.76 MB of gzipped SDK code in
  178 requests. Unthrottled on loopback, first paint still took 3.1 s. One SDK chunk instead of
  about 120 made the code 3.5 MB gzipped, so it was not kept.
- **Pans read no new bytes at SA2.** The SDK keeps the pages it read; a pan's time is drawing.
- **Missing hits are at the view edge.** S6 found hits not drawn in 6 of 25 views, 2 to 25 hits
  each. In the one view checked (Mesh Blocks in Victoria, Melbourne district, 15,741 hits), all
  12 missing hits overlap the view by at most 0.00005° (about 5 m, under one pixel at
  1:126,000): the graph tests the full geometry against the box, the map the drawn, generalised
  one. The other 5 views were not checked. In the cell views the one gap (11 of 44,750, SA1 in
  NSW) comes from counting each feature in the cell of one point on it, which can lie outside the
  view while the feature reaches into it.
- **Cell display is the renderer change.** Reading the cells while the graph counts (the page
  now does) did not change S15: 4.0 to 4.6 s either way, for 1,491 to 2,885 cells. An untested
  alternative: five copies of the cells layer, one per colour class, each with a fixed renderer
  and a layer view filter `cell IN (...)`, since filters cost about 1 s here and renderer changes
  more.
- **Hidden layers read their footers.** A `ParquetLayer` added with `visible: false` still reads
  its file's footer. The search-count cell layers are now added on the first search; data read
  before first paint fell from 925 KB to 581 KB, and first paint did not change (4.4 to 4.7 s).
- **Mesh Block pans are slow to draw.** At about 1:73,000 a pan reads 0 to 1 MB and takes 0.8 to
  11 s to go idle on SwiftShader (S2 table). The first pan of each run took 14.6 to 15.9 s and
  sets the p95; it probably still carries the end of the first load, which the harness's 0.8 s
  quiet wait did not catch. SA2 pans earlier took 0.7 to 5.9 s.

## Not checked

- A real GPU. All drawing is SwiftShader on 4 CPUs, shared with Fuseki, sqlib and the other
  builds on this machine.
- Firefox and Safari.
- Blob storage or a CDN. The link is emulated on loopback; HTTP/2 was not tested.
- `queryFeatureCount` with a geometry was used for S6 counts on loaded features only; it was not
  checked against the file.
- Popup content against the graph for every level; it was checked by eye for SA2 and Mesh Blocks.
- Whether a cell drawn at the edge of the view holds hits outside it: S6 for cells compares the
  sum of the counts of drawn cells that intersect the view with the hits that intersect the view.
