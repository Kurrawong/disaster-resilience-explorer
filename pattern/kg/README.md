# KG plane: Jena index and sqlib queries

Package `kg-index-and-queries` of the spatial KG pattern (pm project
`spatial-kg-pattern`). Design: https://claude.ai/artifact/QRYvQUH61heqMsM19rJ64r
(draft 5). This directory runs Fuseki (Kurrawong Jena fork, Lucene) and sqlib
on one machine, holds the index configuration and the seven stored queries,
and measures them. Clients read [API.md](API.md).

## Parts

| File | What |
| --- | --- |
| `compose.yaml` | Fuseki `ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690` (port 3330), sqlib `sqlib-local:kg` (3035), Caddy (3080, gzip and zstd) |
| `build-sqlib-image.sh` | Builds `sqlib-local:kg` from a sqlib checkout (default `../sqlib` beside this repository), through the host proxy if one is set |
| `config.ttl` | Fuseki dataset `pattern` and the SHACL indexes `reference` and `instance` |
| `load.sh` | `tdb2.tdbloader` (or Jena xloader with `LOADER=xloader`, through `xload.sh`), then `shacltextindexer`, offline; writes `measurements/load.json` |
| `reindex.sh` | Rebuilds the Lucene indexes only, after a `config.ttl` change |
| `queries/*.rq` | The stored queries; they take the Lucene query string and CQL2-JSON filter as values ([API.md](API.md)) |
| `bootstrap.mjs` | Registers the backend, the library (slug `asgs-pattern`) and the queries with their `tool` objects; idempotent |
| `measure.mjs` | Collects the measurements and checks, and renders the table below |
| `experiments/wildcard.sh` | Trailing-wildcard queries under two query-parser settings |
| `testdata/synth.py` | Test data only: pattern triples made from the ABS GeoPackage, used before the release existed |

## sqlib web app and MCP

sqlib runs in `dual-http` mode (`compose.yaml`): the REST API, the published tools at
`/tools/asgs-pattern/<query>`, and MCP at `http://127.0.0.1:3035/mcp/asgs-pattern`, one tool
per published query. To browse the library in sqlib's web app, build `packages/web` from the
same sqlib commit as the server image and serve `packages/web/.output/public` with a
`config.json` of `{"apiBaseUrl":"http://127.0.0.1:3035"}` beside it. On monstera that is the
`kg-sqlib-ui` container (Caddy) at http://127.0.0.1:3036/queries. A web app from another commit
than the server rejects its responses ("unrecognized_keys").

### Public routes and the prod environment

The front door (`Caddyfile`, port 3080) passes only what the Area Brief and an agent need: the
tools and MCP of `asgs-pattern` (27 queries) and `asgs-study` (rule set `priority`, as tool
`priority-sa1s`, which runs on the N-Triples of `area-priority-facts` or, with no data, on the
Cyclone Yasi facts, in 0.8 s), `POST /execute` and rule set execute (both run stored entities by
id), and the GET routes the page reads. Everything else answers 403, so the catalogue changes only
through port 3035 on the loopback (decision `demo-hybrid-reads-server-writes-browser`). Fuseki
stops any query after 60 s.

Libraries `asgs-pattern` and `asgs-study` each have an environment `prod`, made on 2026-12-08
from the then current versions. With `SQLIB_ENVIRONMENT=prod docker compose up -d`, the tools,
MCP and `/execute` run the versions `prod` points to; a page built with `SQLIB_ENV=prod` (or
opened with `?env=prod`) loads the study library and the priority rule set at those versions too.
A new version reaches the demo when it is promoted: move the environment's pointer in sqlib's
web app, or `PUT /environments/<id>/pointers` with `{"entity": ..., "version": ...}`. Unset, each
query runs at its current version, which suits work on monstera.

### Tests and benchmark in sqlib

`node sqlib-suite.mjs` (with `SQLIB_URL`) registers 11 tests of the published queries in library
`asgs-pattern`, tagged `urn:asgs-pattern:tag:suite`, against the Fuseki backend: seven compare the
whole result with the one recorded when the test was written (counts of "gold rush" by type, the
Canadian and VHR H0507 items, Braidwood, the CQL-filtered SA2s), and four are smoke tests. Every
case has a time budget, so a slow correct answer fails. It then runs the suite. `--golden` records
the expected results again; `--bench` freezes a benchmark of the same queries and inputs (10
repeats after 2 warm-up runs) and prints the medians. Both are in the web app under Tests and
Bench. On monstera on 2026-11-25 every tool answered in 2 to 4 ms, except Mesh Blocks per SA3
(50 ms) and all Mesh Block fids in the Sydney box (336 ms).

## Run it

From the repository root: `just pattern::image`, `just pattern::index`, `just pattern::up`,
`just pattern::measure-kg`, and `just pattern::down` to stop. By hand, from this directory:

1. `./build-sqlib-image.sh`
2. `./load.sh ~/pattern-data/release/ed4-pattern-1/asgs-pattern.nq.gz`
3. `docker compose up -d`
4. `SQLIB_URL=http://127.0.0.1:3035 node bootstrap.mjs && docker compose restart sqlib`.
   sqlib publishes tools when it starts, so a new or changed query needs the restart.
5. `node measure.mjs collect && node measure.mjs render`

## Index layout

Since 14 December 2026 the store has two Lucene indexes. The sections below were written for the
three indexes before it (`features`, `documents`, `addresses`); their fields and shapes are unchanged.

| Index | Holds | Stored queries |
| --- | --- | --- |
| `reference` | regions, suburbs and councils (`features` before); classification items | `features-query`, `features-facet-drilldown`, `features-fids`, `pattern-feature`, `item-values`; `documents-query` and `facet` with `index=reference` |
| `instance` | text items, places and events (`documents` before); G-NAF addresses (`addresses` before) | `addresses-query`, `addresses-fids`; `documents-query` and `facet` with `index=instance` |

An address also indexes its `rdf:type` as `docType`. A caller filters `docType` to the text types
for a text search, and to `gnaf:Address` for an address search. The benchmark in
`../bench/layout/README.md` compares the two layouts.

## The index

One Lucene document per `geo:Feature`. Every field below is in `config.ttl`.

| Field | Type | Path | Use |
| --- | --- | --- | --- |
| `label` | text, default search, stored | `rdfs:label` | name search (BM25) |
| `labelPrefix` | text, edge n-gram per word | `rdfs:label` | "bra" finds Braidwood |
| `code` | keyword, sortable, stored | `dcterms:identifier` | exact code, returned by `luc:fields` |
| `codePrefix` | text, edge n-gram whole value | `dcterms:identifier` | "10102" finds 101021007 |
| `entityType` | keyword, facetable, multi | `rdf:type` | filter and count by class |
| `layer` | keyword, facetable, sortable, stored | `pat:layer` | filter and count by layer |
| `fid` | integer, sortable, stored | `pat:fid` | numeric sort and filter |
| `fidKey` | keyword, sortable, stored | `pat:fid` | fast read of fids (doc value) |
| `ancestor` | keyword, facetable, multi | `skos:broaderTransitive` | "inside this area", any level |
| `ancSte` to `ancSa1` | keyword, facetable | `skos:broaderTransitive` with `sh:pattern "/<level>/"` | counts per area at one level |
| `parent` | keyword, facetable | `geo:sfWithin` | direct parent |
| `area` | double, facetable, sortable | `asgs:areaAlbersSqKm` | range filter, range facets |
| `changeLabel` | keyword, facetable | `asgs:changeLabel` | filter and count |
| `cell` | keyword, sortable, stored | `pat:cell` | prefix search with CQL2 `like` |
| `cell5` to `cell8` | keyword, facetable | `pat:cell5` to `pat:cell8` | counts per cell |
| `dim:cells` | facet hierarchy over `cell5` to `cell8` | | drill-down counts (no tool uses it) |
| `location` | LatLon shape, not stored | `( geo:hasDefaultGeometry geo:asWKT )` | CQL2 spatial filters |

## Findings

- **luc:fields is back on `sha-ff15690` and fast enough for S4.** The design
  note said `sha-e2f4b0d` removed it. On `sha-ff15690` it reads 63,451 fids in
  0.11 to 0.21 s from a sortable keyword doc value (`fidKey`), and in 0.43 to
  0.57 s from the stored copy of an integer field (`fid`). Reading the same
  fids by joining TDB2 (`?e pat:fid ?fid`) took 0.68 to 3.4 s. I think the
  fork could read an integer field's numeric doc value the same way; that is pm
  task `fork-luc-fields-int-docvalues`.
- **Trailing wildcards work with the fork's default parser settings.** The
  demo pinned `sha-e2f4b0d` because a trailing-wildcard query returned no rows
  on `sha-3928057`. On this index, 9 queries (`braid*`, `wagga wag*`,
  `north syd*`, `10102*`, `kil*`, phrases, plain words) through `luc:query`
  (2 field specs) and `text:query` gave the same counts on `sha-3928057` and
  `sha-ff15690`, with the defaults and with `text:splitOnWhitespace true;
  text:autoGeneratePhraseQueries false`: 54 of 54 rows equal per image
  (`measurements/wildcard-*.json`). So I could not reproduce the failure, and
  I cannot say whether 56f604f caused it. The demo's index or data may differ;
  I did not test with the demo's data. `config.ttl` keeps the defaults.
  `E45/5326` fails unescaped on both images, as the fork documents.
- **Facet hierarchy works, flat fields fit the tool better.** `dim:cells` over
  `cell5` to `cell8` returns the resolution-5 cells, and the children of a path
  given as `=` clauses (`cell5 = R86062` gives its resolution-6 children, with
  the same counts as a flat facet on `cell6` under the same filter). It
  answers one path at a time. The viewport needs all cells at one resolution
  over a filter, which the flat field gives in one call. A hierarchy level is
  also never counted sideways (fork docs, "Which fields are counted
  sideways").
- **Sideways counts are the fork default.** `facet` uses them; with
  `layer=sa2` the layer facet still shows the other layers. Cell and area
  counts use `"drilldown"`, so they equal a `GROUP BY` over the result set.
- **The ancestor at one level is a field of its own.** A value constraint
  (`sh:pattern "/sa2/"`) on the `skos:broaderTransitive` occurrence keeps one
  level per field, so "all SA2s for this filter" is one facet call.
- **WKT axis order matters to the indexer.** WKT with the EPSG:7844 prefix is
  read as lat lon. A test file with lon lat under that prefix failed to index
  for all 66,466 geometries ("Failed to parse WKT for field 'location'"). The
  release writes lat lon (`dec-geom-wkt-lat-lon`). Jena GeoSPARQL logs "SRS URI
  not recognised" for EPSG:7844, and `geof:minX` returns the least latitude.
  `pattern-feature` swaps the axes for its bbox.
- **The bbox of a large polygon is slow without a stored bbox.**
  `pattern-feature` reads `pat:minLon`, `pat:minLat`, `pat:maxLon` and
  `pat:maxLat` when the release has them (pattern-build adds them to the final
  release). Without them it computes `geof:envelope` over the full WKT: AUS
  2.0 to 2.3 s, a state 0.1 to 0.3 s, an SA2 0.03 to 0.06 s (test data). Four
  `geof:minX`-style calls took 7.9 s for AUS.
- **The slowest calls are the widest.** In the release run, the slowest
  search and facets pairs were `q=1*` (381 ms, about 441,000 hits) and the
  whole-country bbox (324 ms). The slowest counts were cell resolution 8 (p95
  818 ms) and area `sa1` (p95 910 ms), both over filters that match most of
  the index: they return up to 67,029 cells or 63,485 areas per call. Under
  1 s here, but they grow with the number of distinct values, so at 15
  million features a whole-country count at a fine level may miss S13.
  The client should ask for a resolution that fits the view.
- **With the release's stored bbox, `pattern-feature` takes 28 to 46 ms**
  (p50, p95), AUS included (0.08 s, against 2.0 to 2.7 s from the WKT).
- **The full budget of 200,000 fids** (all 374,803 test Mesh Blocks, cut at
  the budget) took 0.74 to 1.02 s and 440 KB gzip through the front door, in 3
  runs. The budget is above S4's 100,000-hit case, so it is over 400 KB.
- **sqlib sends no compressed responses.** Caddy in front of sqlib adds gzip
  and zstd by `Accept-Encoding`. It holds no state and no spatial logic.
- **A search with no hits returns no rows**, so it carries no `?totalHits`;
  clients read no rows as 0.

## Measurements

<!-- measurements: generated by `node measure.mjs render`; do not hand-edit -->

Measured 2026-11-27 02:48 UTC, 5 repetitions, through the front door (http://front: Caddy, sqlib, Fuseki on one 4-CPU machine, client on the same machine, no network). Index: 457,401 features (aus 2, gccsa 35, lga 548, mb 374,917, sa1 63,485, sa2 2,571, sa3 367, sa4 108, sal 15,358, ste 10). The design targets 15 million; these numbers are at this scale only.

| Criterion | Measure | Result | Target | |
| --- | --- | --- | --- | --- |
| S3 | search + facets in parallel, 35 filters × 5 | p50 21.6 ms, p95 141.5 ms | p95 < 500 ms | met |
| | search alone | p50 11.2 ms, p95 141.3 ms | | |
| | facets alone | p50 19.8 ms, p95 109.6 ms | | |
| S4 | viewport fids, mb, 1,000 target: 1,010 fids | p50 10.4 ms, p95 16.7 ms; 2.1 KB gzip (6.8 KB raw) |  |  |
| S4 | viewport fids, mb, 10,000 target: 10,150 fids | p50 51 ms, p95 57.8 ms; 23 KB gzip (66 KB raw) |  |  |
| S4 | viewport fids, mb, 100,000 target: 100,716 fids | p50 289.7 ms, p95 330 ms; 219.8 KB gzip (660.6 KB raw) | < 1 s, < 400 KB | met |
| S13 | cell counts (res 5 to 8) and area counts (sa4, sa2, sa1), 35 filters | p50 6.9 ms, p95 152.8 ms | p95 < 1 s | met |
| | cell res 5 | p50 7.3 ms, p95 75.9 ms | | |
| | cell res 6 | p50 6.9 ms, p95 117.4 ms | | |
| | cell res 7 | p50 7.5 ms, p95 241.6 ms | | |
| | cell res 8 | p50 8.9 ms, p95 426.7 ms | | |
| | area sa4 | p50 5.4 ms, p95 58.4 ms | | |
| | area sa2 | p50 5.4 ms, p95 72 ms | | |
| | area sa1 | p50 5.8 ms, p95 438.4 ms | | |
| S9 | responses scanned for WKT | 0 of 1109 (574708.7 KB); export control shows WKT | 0 | met |
| | feature detail | p50 7.9 ms, p95 102.5 ms | | |

| Load and index | |
| --- | --- |
| Input | asgs-stats-prov.nq.gz, 624 MB gzip, 49,521,484 quads |
| tdb2.tdbloader | 569 s, TDB2 11.66 GB |
| shacltextindexer | 341 s, Lucene 986 MB, taxonomy 7.7 MB |

| Correctness (R3, R11): filter | set | total kg / reference | keys compared | result |
| --- | --- | --- | --- | --- |
| all | luc:query hit set, grouped in TDB2 | 457401 / 457401 | layer 10, changeLabel 4, ancSa4 108, ancSa2 2571, cell6 11496, cell8 67029, areaBuckets 8 | facet ancestor sa4: 89 differ; area counts sa4: 89 differ; area counts sa2: 2198 differ |
| text-north | luc:query hit set, grouped in TDB2 | 510 / 510 | layer 6, changeLabel 3, ancSa4 71, ancSa2 0, cell6 138, cell8 231, areaBuckets 6 | facet ancestor sa4: 73 differ; area counts sa4: 73 differ; area counts sa2: 222 differ |
| layer-sa2 | TDB2 only | 2571 / 2571 | layer 1, changeLabel 4, ancSa4 108, ancSa2 0, cell6 937, cell8 2506, areaBuckets 6 | equal |
| anc-nsw | TDB2 only | 139947 / 135264 | layer 6, changeLabel 4, ancSa4 30, ancSa2 669, cell6 3012, cell8 19280, areaBuckets 8 | facet layer: 2 differ; facet ancestor sa4: 28 differ; area counts sa4: 28 differ; area counts sa2: 573 differ; area histogram: 6 differ |
| anc-sa4-101 | TDB2 only | 6542 / 6056 | layer 4, changeLabel 3, ancSa4 1, ancSa2 29, cell6 349, cell8 2336, areaBuckets 8 | facet layer: 2 differ; facet ancestor sa4: 2 differ; area counts sa4: 2 differ; area counts sa2: 32 differ; area histogram: 6 differ |
| anc-two-states | TDB2 only | 142790 / 137639 | layer 6, changeLabel 4, ancSa4 33, ancSa2 841, cell6 4991, cell8 23525, areaBuckets 8 | facet layer: 2 differ; facet ancestor sa4: 29 differ; area counts sa4: 29 differ; area counts sa2: 736 differ; area histogram: 7 differ |
| change-new | TDB2 only | 11511 / 11511 | layer 4, changeLabel 1, ancSa4 81, ancSa2 429, cell6 310, cell8 1943, areaBuckets 8 | equal |
| area-mid-sa2 | TDB2 only | 722 / 722 | layer 1, changeLabel 4, ancSa4 82, ancSa2 0, cell6 364, cell8 722, areaBuckets 1 | equal |
| bbox-sydney | luc:query hit set, grouped in TDB2 | 68558 / 68558 | layer 10, changeLabel 4, ancSa4 16, ancSa2 366, cell6 58, cell8 1934, areaBuckets 8 | facet ancestor sa4: 17 differ; area counts sa4: 17 differ; area counts sa2: 290 differ |
| bbox-text | luc:query hit set, grouped in TDB2 | 80 / 80 | layer 5, changeLabel 2, ancSa4 14, ancSa2 0, cell6 17, cell8 48, areaBuckets 4 | facet ancestor sa4: 13 differ; area counts sa4: 13 differ; area counts sa2: 30 differ |

| Match check (R2, partly) | params | kg | reference | reference by |
| --- | --- | --- | --- | --- |
| bbox | ancestor=ste/8 bbox=149.10,-35.32,149.16,-35.26 | 890 | 865 | geof:sfIntersects over TDB2 (Jena GeoSPARQL), same ancestor |
| bbox | ancestor=sa3/10102 bbox=149.2,-35.6,149.8,-35.2 | 1067 | 1019 | geof:sfIntersects over TDB2 (Jena GeoSPARQL), same ancestor |
| bbox | ancestor=sa4/101 bbox=149.5,-36.5,150.0,-36.0 | 177 | 146 | geof:sfIntersects over TDB2 (Jena GeoSPARQL), same ancestor |
| bbox | ancestor=gccsa/8ACTE bbox=149.0,-35.5,149.05,-35.4 | 11 | 11 | geof:sfIntersects over TDB2 (Jena GeoSPARQL), same ancestor |
| text | q=braid* | 2 | 1 | REGEX on a word start of rdfs:label, or code prefix, over TDB2 |
| text | q=wagga* | 14 | 7 | REGEX on a word start of rdfs:label, or code prefix, over TDB2 |
| text | q=north* | 510 | 234 | REGEX on a word start of rdfs:label, or code prefix, over TDB2 |
| text | q=mel* | 69 | 32 | REGEX on a word start of rdfs:label, or code prefix, over TDB2 |
| text | q=port* | 112 | 31 | REGEX on a word start of rdfs:label, or code prefix, over TDB2 |

<!-- end measurements -->

The correctness rows compare the tools with a `GROUP BY` over TDB2. For a
filter with only layer, area, change label, class or ancestor clauses, the set
comes from TDB2 alone. For a filter with text or a bbox, the set is the
`luc:query` hit list, and the grouping is done in TDB2; this checks the facet
counting, but it does not check the text or spatial match. A field the filter
selects on is left out of the facet comparison, because it is counted
sideways.

## What I did not check

- Scale: the index holds the counts in the table above. The design targets
  15 million features; nothing here was measured at that scale.
- Network: client, Caddy, sqlib and Fuseki are on one machine. The S
  targets assume 20 Mbps and 50 ms round trip.
- R2 in full: ASGS has no date property, so no date range was tested. The text
  and spatial matches were not compared with an independent reference (for
  example a GeoSPARQL `sfIntersects` over TDB2).
- R12 in part: the area histogram of `features-facet` is compared with a
  bucketed `GROUP BY` for each correctness filter without an area clause. No
  date histogram exists, as ASGS has no date.
- Concurrency: every measurement runs one request (or one search and facets
  pair) at a time.
- Cold caches: each filter runs once before it is timed.
- Other load: pattern-web's client may have called the same stack during the
  release run; I did not stop it.
- The wildcard experiment ran on the AUS to SA1 test index, not on the release.
- Earlier runs are kept: `measurements/results-testdata-mb.json` (441,269 test
  features, same targets met: S3 p95 366 ms, S4 757 ms and 219 KB, S13 p95
  404 ms) and `measurements/results-stage-sa2.json` (AUS to SA2 stage, 1 rep,
  checks only).

## The documents index (release ed4-text-1)

A second SHACL index, `documents`, holds one Lucene document per
`txt:WikipediaArticle` (12,400). A separate index keeps the BM25 statistics
of article text apart from the region names in `features`.

| Field | Type | Path | Use |
| --- | --- | --- | --- |
| `docTitle` | text, default search, stored | `dcterms:title` | BM25, title boost |
| `docAbstract` | text, default search, stored | `dcterms:abstract` | BM25 |
| `docBody` | text, default search | `schema:articleBody` | BM25 and phrase search |
| `docType` | keyword, facetable, multi | `rdf:type` | count by type |
| `docUrl` | keyword, stored | `schema:url` | link to the article |
| `docChars` | integer, sortable, stored | `txt:characters` | article length |
| `docRegion` | keyword, facetable, stored, multi | `dcterms:spatial` | the linked SAL or LGA |
| `docSte` | keyword, facetable, multi | `( dcterms:spatial geo:sfWithin )`, `/ste/` | count and filter by state |
| `docSa4`, `docSa3`, `docSa2` | keyword, facetable, multi | `( dcterms:spatial asgs:overlaps )`, `/<level>/` | count and filter by area; an article counts in each area its region overlaps |

Two stored queries use it with `index=instance`: `documents-query` (BM25 page with total) and
`facet` (counts by type, state, SA4 and SA2). Both take the fields,
the Lucene query string and a CQL2-JSON filter as values ([API.md](API.md)). `documents-item` gives one item's attributes, the region
it links to and the SA2s it touches, with a heritage place's terms and an event's
impacts; `documents-item-fids` gives the Mesh Block fids of that region. The Area
Brief (`../stacks/web`) searches and shows items with them.

The index holds three item classes: Wikipedia articles (`txt:WikipediaArticle`,
release ed4-text-1), Victorian Heritage Register places (`plc:HeritagePlace`) and
AIDR disaster events (`plc:DisasterEvent`, both release ed4-places-1). A place or
event links to the Mesh Block that holds its point, so its area fields come from
that Mesh Block's `skos:broaderTransitive`; one off the coast links to a state.

To load both releases and index them, from this directory:

1. `export FUSEKI_IMAGE=$(./build-fuseki-image.sh | tail -1)` builds the image
   from Kurrawong/jena `main`. Leave it unset to use `sha-ff15690`, which is
   `main` on 2026-11-24.
2. `../text/scripts/blob.sh get derived ed4-text-1/release/20261124T0730Z/asgs-text.nq.gz ~/text-data/release/ed4-text-1/asgs-text.nq.gz`
   (needs `ASGS_BLOB_ACCOUNT` and `ASGS_BLOB_DERIVED_SAS`), or build it with `just pattern::text`.
3. `./load.sh ~/pattern-data/release/ed4-pattern-1/asgs-pattern.nq.gz ~/text-data/release/ed4-text-1/asgs-text.nq.gz`
4. `docker compose up -d`, then `SQLIB_URL=http://127.0.0.1:3035 node bootstrap.mjs && docker compose restart sqlib`
5. `just pattern::demo` from the repository root, and search `"gold rush"`

Measured in the cloud container on the text release alone, with the server
jar built from `main` (ff15690): load 34 s, both indexes 18 s, `documents`
21.3 MB. The phrase query `"gold rush"` returns 265 articles in 0.03 to
0.06 s, and its facets (by state: Vic 123, NSW 52, Qld 32) in 0.02 to 0.03 s
(`measurements/documents-cloud.json`).

On David's MacBook Air (Docker Desktop with 6.2 GB, image `sha-ff15690`, text
release alone) the load took 178 s and the indexes 22 s, and `"gold rush"`
gave the same 265 articles and the same top three
(`measurements/documents-mac.json`). `load.sh` and `reindex.sh` now default to
`-Xmx4g`, because `-Xmx8g` was killed there (exit 137).

- A title boost needs the internal field name in the query string
  (`docTitle:(gold)^3 OR (gold)`), which the Area Brief writes for
  `titleBoost`. The fork scopes fields with `fieldSpec`, which takes no
  per-field weight.
- `luc:query` has no highlighting yet (`?snippet` is reserved), so the page
  shows no snippets.
- `facet` on the instance index counts an article once in each SA4 and SA2 that its SAL
  or LGA overlaps, so SA counts sum to more than the total.
