# QLever beside Fuseki

The files here build a QLever index of the KG and answer the app's store calls with it, so the
two stores can be compared on the same data and the same calls. The app itself runs on Fuseki.

| File | What it does |
| --- | --- |
| `slice.sh` | Writes an ACT slice of the KG inputs (`pattern/deploy/kg-inputs.txt`) to stdout: 8.7 million quads of 90 million. |
| `extras.py` | Writes the BM25 text records and each feature's bounding box, which QLever needs beside the quads. |
| `views.json` | The materialized views the index is built with. |
| `build.sh DIR QUADS…` | Builds the index with its views and text index, and writes `DIR/build.json`: times, triples per second, peak memory, view rows and size on disk. |
| `serve.sh DIR [PORT]` | Serves the index on 127.0.0.1 (port 7401), with the views kept in memory. |
| `gen.py` | Writes `queries/`, the parameterised QLever queries that answer the app's search, facet and SEIFA calls, and `queries/descriptions.json`, each query's sqlib description. The query texts have no comments. |
| `capture.cjs` | Drives the app in headless Chromium through one visitor session and writes each request it makes to its API as `calls.json`. |
| `compare.mjs CALLS.json [REPS]` | Runs a recorded app session against both stores through sqlib's `/substitute`, and writes the answers' agreement and the times. With `DRY=1 DUMP=FILE` it only writes each call's query text for each store. |
| `pool.py CALLS.json OUT A B C QUADS…` | Writes visitor sessions with distinct arguments for `bench.sh`: the recorded session with its regions, words, fids and map boxes moved elsewhere in the KG, in three sets that share no call. |
| `drive.mjs measure\|stream DUMP.json STORE …` | Sends dumped calls to one store: each call once from one client, or whole sessions from several clients for a time. |
| `bench.sh QLEVER_DIR FUSEKI_VOLUME SETS OUT` | Runs the cold, warm, hot and throughput loads on each store in turn, held to the site VM's CPUs and memory, and writes `OUT/summary.json`. |
| `national.sh CALLS.json` | Runs `bench.sh` on the national KG on a kept build VM: copies the inputs and the Fuseki snapshot from `kg-store`, builds the QLever index, writes the sessions and uploads the results. |
| `library.mjs` | Registers `queries/` in sqlib as the library `urn:asgs-pattern:library:qlever-bench`, so the queries that ran can be read after the index is gone. `just up` runs it. |

## Build and serve the ACT slice

```bash
pattern/kg/qlever/slice.sh | gzip > act.nq.gz
pattern/kg/qlever/build.sh idx act.nq.gz
pattern/kg/qlever/serve.sh idx
```

On 4 CPUs and 12 GB the slice builds in about 100 s, with a peak of 0.9 GB.

## How the app's calls map to QLever

Fuseki answers search and facet calls with Lucene (`luc:query`, `luc:facet`); QLever answers
them with its text index and the views. The other stored queries run unchanged on both stores,
except `area-seifa-deciles`, which reads the view `mv-sa1-seifa`.

| Fuseki | QLever |
| --- | --- |
| A Lucene query string | Up to two words, each a sqlib constant parameter (`?000w1`, `?000w2`), so each call shape has one query per word count |
| One answer with a page and its total | A page query and a count query |
| `s_intersects` with a box | A test on the features' bounding boxes |
| Facet counts that ignore the filter on their own field | The same, written into the facet queries |

On the ACT slice, 117 of the 131 calls of a recorded session (`compare.mjs`) give the same
answer on both stores. The rest differ in these ways:

- Fuseki's fuzzy terms (`fire~1`) have no QLever counterpart, so QLever finds fewer addresses for
  some words (20 against 63 for `fire`).
- The bounding-box test keeps up to 0.5 % more features than Fuseki's polygon test. QLever's
  polygon test (`geof:sfIntersects`) took 5.6 to 6.7 s for each new box, because it intersects
  every polygon in the index with the box.
- QLever writes integers as `xsd:int` where Fuseki writes `xsd:integer`, and rewrites point WKT
  with six decimals.
- Pages ordered by tied scores can list different items.

## National benchmark of 2026-12-11

`bench.sh` ran a recorded session of 185 app calls (129 distinct calls that both stores could
run) on the national KG: 169 million quads in Fuseki, 247 million triples in QLever. The build VM
had 8 vCPUs and 64 GB. Each store had 4 CPUs and 16 GB: Fuseki a 6 GB heap, QLever 12 GB of query
memory and a 2 GB result cache. The loads follow the ts-benchmarking repository:

- **cold:** both stores restarted with an empty page cache, then each call once, in session order.
- **warm:** each store's files read into the page cache and similar calls (other search words,
  boxes moved 0.013°) run five times, then each call once in a random order. The variation only
  changed search words and boxes, so 73 of the 131 calls (area statistics, labels, export, places,
  study area, Mesh Block persons and the statistics list) ran five times with the same arguments
  before they were measured.
- **hot:** each call five times back to back, which QLever answers from its result cache.

| Load | Fuseki p50 | Fuseki p95 | QLever p50 | QLever p95 |
| --- | --- | --- | --- | --- |
| cold | 20 ms | 474 ms | 19 ms | 25.7 s |
| warm | 9 ms | 86 ms | 18 ms | 25.3 s |
| warm, without `pattern-export-rdf` | 9 ms | 86 ms | 18 ms | 403 ms |
| hot | 7 ms | 84 ms | 5 ms | 45 ms |

Warm times per kind of call, in ms unless marked s, with the median and the slowest call (n is the
number of distinct calls of that kind). A kind's calls differ in how much data they match: an
address list with no search words over a box that covers Australia matches 15 million addresses,
one with a word a few hundred. Every call's time under each load is in
`pattern/kg/measurements/qlever-bench/calls.csv`.

| Call | n | Fuseki median | Fuseki slowest | QLever median | QLever slowest |
| --- | --- | --- | --- | --- | --- |
| pattern-export-rdf | 7 | 4 | 5 | 25.6 s | 30.1 s |
| addresses-query | 14 | 12 | 468 | 23 | 10.7 s |
| features-facet | 6 | 13 | 76 | 1.2 s | 2.7 s |
| features-query | 26 | 6 | 60 | 11 | 150 |
| mesh-block-persons | 1 | 6 | 6 | 117 | 117 |
| area-priority-facts | 2 | 9 | 13 | 73 | 77 |
| area-counts | 13 | 33 | 91 | 31 | 60 |
| places-points | 2 | 59 | 86 | 28 | 39 |
| area-health-conditions | 9 | 22 | 92 | 20 | 33 |
| area-age-bands | 9 | 21 | 83 | 19 | 30 |
| labels | 17 | 3 | 4 | 6 | 29 |
| documents-facet | 6 | 19 | 32 | 9 | 28 |
| area-seifa-deciles | 8 | 35 | 146 | 15 | 28 |
| area-sa1-centroids | 2 | 33 | 48 | 24 | 26 |
| documents-query | 4 | 5 | 11 | 7 | 26 |
| stats-catalogue | 1 | 5 | 5 | 9 | 9 |
| features-fids | 2 | 5 | 5 | 3 | 4 |

Throughput, with QLever's result cache off because the test repeats its calls: Fuseki 37, 134 and
93 calls per second with 1, 4 and 16 clients; QLever 0.5, 1.9 and 1.5. Each client looped over the
same 129 calls, so Fuseki ran each about 17 times in a minute while QLever did not finish one pass.
The results are in `pattern/kg/measurements/qlever-bench/`.

This run is not like for like, and the method below replaces it: the warm load repeated arguments,
the throughput test repeated calls, QLever's cache was off for throughput only, and both stores'
files fitted in the build VM's 64 GB of page cache, where the site VM has 16 GB.

Under the warm load QLever was faster on 35 of 89 comparable calls. These calls had the largest
gaps:

| What the user did | Call | Fuseki | QLever |
| --- | --- | --- | --- |
| Showed a study's priority clusters: the map draws the outlines of their SA1s, 15 to a call | `pattern-export-rdf` (7 calls) | 3 to 5 ms | 25 to 30 s |
| Opened Explore with Australia in view and no search text: the Addresses tab shows the count in view (`limit=1`) | `addresses-query`, 15.1 million matches | 462 ms | 10.7 s |
| The same with the map on north Queensland | `addresses-query`, 437,000 matches | 86 ms | 2.5 s |
| Opened Explore with no search text: the facet counts in view | `features-facet` | 75 ms | 2.7 s |
| Opened a study area's statistics | `area-seifa-deciles` | 146 ms | 28 ms |
| The same | `area-health-conditions` | 92 ms | 33 ms |

Lucene counts the matches of a query from its index; QLever produces each match to count it, so
its time grows with the number of addresses in view. The export query copies its subjects with
`BIND (?iris AS ?s)` and joins a property path; why QLever takes 25 s on it has not been measured.
The area statistics join census observations by region, which QLever answers from its sorted
indexes.

`study-area-of-source` ran out of QLever's query memory in every load, with 97 MB left beside the
preloaded views.

To answer the app's calls at all, QLever needed 68 generated queries (one per call shape, number of
search words and optional filter), 7 materialised views, a BM25 text index built from records that
`extras.py` writes, and sqlib constant parameters, which only an unreleased sqlib build has. Fuseki
answers every call of a kind with one stored query and different arguments: all 26 feature searches
ran `features-query`, where QLever has 36 feature queries. The first version of the generated queries wrote each
optional filter as `!BOUND(?x) || EXISTS {…}`; QLever read the whole view for it even when the
filter was unset, and a facet took 1.2 s that now takes 1 ms.

## Benchmark method from 2026-12-14

Warm means a store has served realistic traffic and the measured calls were not part of it (pm
decision `bench-warm-disjoint-mixed-warmup`, project `spatial-kg-pattern`).

`pool.py` makes visitor sessions from the recorded session (`capture.cjs`). Each session is the
recorded one with its arguments moved to other places in the KG, so its calls take the same query
paths with other values:

| Argument | Moved to |
| --- | --- |
| Region IRI (Mesh Block, SA1 to SA4, SAL, LGA, Edition 3 or 4) | The IRI k places on in that layer's code-sorted list, so neighbouring codes stay neighbours |
| Mesh Block or feature fid | The same, in that layer's sorted fids |
| Search word | The word k places on in the sorted words of suburb and street names; a number to another number |
| Map box narrower than 5° | Moved with the session's other narrow boxes, to centre on an address point |
| Wider map box | Moved by up to 0.5° |

k is different for every session, and a value moves the same way throughout its session, so the
calls of one click agree. Classification codes, measures, datasets, states, place types, document
types and the two hazard events stay as they are, because every visitor asks for the same ones;
`pool.json` counts the calls that therefore repeat across sessions. The sessions form three sets
that share no other call: A warms a store, B is measured, C is throughput traffic.

`bench.sh` runs each store alone, with 2 CPUs and 16 GB (its page cache included), as on the site
VM (`Standard_L2as_v4`). Fuseki has a 6 GB heap; QLever 12 GB of query memory with its own result
cache inside it. Every load starts with the store restarted and the OS page cache dropped:

- **cold:** each call of B once, in a random order.
- **warm:** every session of A from 2 clients, the same traffic for both stores, then each call of B
  once, in a random order.
- **hot:** after warm, 100 calls of B once unmeasured and five times measured.
- **throughput:** the warm-up again, then sessions of C from 1, 4 and 16 clients, a minute each,
  each run taking the sessions after the last.

The summary reports the calls repeated across sessions apart from the rest.

A run on the ACT slice on 2026-12-14 checked the method, not the stores: 20 warm-up sessions, 4
measured (387 distinct calls and 81 repeated across sessions) and 60 for throughput, 20 s for each
number of clients. Its results are in `pattern/kg/measurements/qlever-bench-act-2026-12-14/`.

## National benchmark of 2026-12-15

The method above, on the national KG of build 49473444746 (169 million quads, Fuseki with the
`reference` and `instance` Lucene indexes), on the build VM (`Standard_E8ads_v7`) with each store
held to 2 CPUs and 16 GB. The session was recorded from the app with the docType filters and
`reference-documents-query`: 103 calls a session, 10 sessions to warm, 4 measured (304 distinct
calls and 60 repeated across sessions) and 150 for throughput. Results are in
`pattern/kg/measurements/qlever-bench-2026-12-15/`.

| Load, distinct calls | Fuseki p50 | Fuseki p95 | QLever p50 | QLever p95 |
| --- | --- | --- | --- | --- |
| cold | 14 ms | 291 ms | 23 ms | 2,264 ms |
| warm | 9 ms | 151 ms | 22 ms | 2,196 ms |
| hot | 9 ms | 90 ms | 5 ms | 14 ms |

| Throughput | 1 client | 4 clients | 16 clients |
| --- | --- | --- | --- |
| Fuseki, calls/s | 36 | 64 | 41 |
| QLever, calls/s | 1.0 | 0.9 | 2.1 |

QLever answers the area statistics two to four times sooner than Fuseki (warm p50 20 to 40 ms
against 34 to 87 ms), and is slower on every search and facet call: `features-facet` 2.2 s against
20 ms, `addresses-query` p95 9.3 s against 0.5 s, `documents-facet` up to 13 s. Its own
`pattern-export-rdf` takes 1 s nationally against Fuseki's 9 ms. Twelve QLever calls failed, all
on memory. A fairness review of this run found that two translation bugs and three query shapes
caused most of QLever's time and all 12 failures; the run of 2026-12-16 below has them fixed. The
`study-area-of-source` failures came from QLever scanning and sorting every quad by graph (247
million), not from its result cache.

The calls themselves are in the same folder:

| File | What it holds |
| --- | --- |
| `measured.json.gz` | The 364 measured calls in the order they ran (shuffle seed 1): the app's request to sqlib, the Fuseki query text and QLever's query texts with every argument filled in, and the times of each call in each load |
| `sessions/recorded.calls.json.gz` | The session `capture.cjs` recorded from the app, without its one `area-weights` call (the store it was recorded against had no result for it) |
| `sessions/A.calls.json.gz`, `sessions/B.calls.json.gz` | The warm-up and measured sessions from `pool.py` |

Set C, the throughput traffic (4 MB compressed), and set B's filled query texts are in
`kg-store/build-runs/49473444746/fair-bench/sessions/`. `pool.py` rewrites the same sessions from
the recorded session and the run's KG inputs.

## National benchmark of 2026-12-16

This run repeats the run of 2026-12-15 with the fixes from a fairness review of that run, on the
same national KG (snapshot `f0a27655dfdbc210`, 169 million quads), the same method and the same
recorded session. The build pipeline's stage `bench` ran it on a build VM
(`Standard_E8ads_v7`, run 49645837452). It ran the ACT slice first, with answers checked, and the
national KG after that run passed. Each store was held to 2 CPUs and 16 GB. Results are in
`pattern/kg/measurements/qlever-bench-2026-12-16/`.

This is one app's workload, recorded from an app that was built on Fuseki and its Lucene indexes.
The table per kind of call below is the main result. The mixed percentiles after it hide the
differences between kinds.

What changed for QLever:

| Finding | Change |
| --- | --- |
| A match-all `docAll:*` became the search word `*` | It takes the query with no words |
| `features-facet` crossed every feature with the layer list | The sideways counts are UNION branches, each with its own parameters |
| `study-area-of-source` scanned every quad by graph | It reads the view `mv-study-area`; sqlib cannot fill a constant graph name |
| A wordless page sorted 15 million addresses to return one page | A page with no words has no order; the address total counts rows |
| Each text search also asked for a marker word | The view join keeps to one kind of entity, so the marker is gone |
| `pattern-export-rdf` computed the geometry OPTIONAL for every feature | It is two queries: the subjects' triples, then their geometries' triples |
| `mv-doc` mixed Fuseki's two indexes | The view keeps each document's class, and each query passes its index's classes |
| QLever stopped a query at 120 s and Fuseki at 60 s | Both stop at 60 s |
| The result cache had QLever's default size | 2 GB |
| Failed calls were left out of the percentiles | A failed call counts at 60 s |
| Throughput divided by the run's whole time | It counts the calls that finished in the 60 s window |
| The answers were not compared nationally | Each call of set B runs on both stores and the answers are compared |

### Times per kind of call

Warm load, distinct calls, in milliseconds. Neither store had a failed call in any load.

| Call | Calls | Fuseki p50 | Fuseki p95 | QLever p50 | QLever p95 |
| --- | --- | --- | --- | --- | --- |
| `addresses-query` | 44 | 12 | 567 | 10 | 1,491 |
| `features-query` | 72 | 4 | 88 | 8 | 94 |
| `features-facet` | 16 | 22 | 159 | 108 | 220 |
| `features-fids` | 8 | 6 | 7 | 3 | 4 |
| `documents-facet` | 12 | 3 | 12 | 28 | 106 |
| `reference-documents-query` | 8 | 2 | 3 | 19 | 22 |
| `labels` | 24 | 2 | 4 | 6 | 7 |
| `pattern-export-rdf` | 24 | 9 | 12 | 16 | 17 |
| `area-counts` | 28 | 76 | 195 | 33 | 45 |
| `area-age-bands` | 20 | 45 | 158 | 20 | 30 |
| `area-health-conditions` | 20 | 66 | 271 | 24 | 34 |
| `area-seifa-deciles` | 16 | 93 | 184 | 17 | 22 |
| `area-sa1-centroids` | 4 | 65 | 104 | 22 | 33 |
| `area-priority-facts` | 4 | 27 | 36 | 58 | 64 |
| `mesh-block-persons` | 4 | 10 | 19 | 96 | 106 |

QLever answers the area statistics two to five times sooner. Fuseki answers the searches, facets
and documents sooner. QLever's slowest calls are address searches with no words over a large map
view: a count over millions of addresses, which Lucene counts from its index and QLever counts row
by row.

### All calls

| Load, distinct calls | Fuseki p50 | Fuseki p95 | QLever p50 | QLever p95 |
| --- | --- | --- | --- | --- |
| cold | 14 ms | 293 ms | 16 ms | 125 ms |
| warm | 10 ms | 156 ms | 15 ms | 126 ms |
| repeated call (hot): QLever's result cache on, Fuseki has none | 8 ms | 96 ms | 4 ms | 13 ms |

| Throughput, calls/s in 60 s | 1 client | 4 clients | 16 clients |
| --- | --- | --- | --- |
| Fuseki | 35 | 63 | 38 |
| QLever | 22 | 27 | 30 |

On 2026-12-15 QLever had a warm p95 of 2,196 ms, 12 failed calls and 1 to 2 calls/s.

### Answers

Each of the 412 calls of set B ran once on each store. The comparison takes numbers by value and
WKT coordinates to 6 decimal places, because QLever writes an `xsd:integer` as `xsd:int` and stores
points in its own form.

| Kind of call | Agree |
| --- | --- |
| 11 kinds compared row by row, including the area statistics, the export and `study-area-of-source` | every call |
| `reference-documents-query` totals and pages, `features-fids` | every call |
| `documents-facet` | 20 of 20 facets |
| `features-facet` | 16 of 20 facets |
| `features-query` totals | 28 of 45 |
| `addresses-query` totals | 8 of 29 |
| `area-sa1-centroids` | 0 of 4 |

Each disagreement has one of three causes:

- **Fuzzy terms:** the app sends Fuseki fuzzy terms such as `grigson~1`, which QLever's text search
  has no counterpart for. Fuseki then finds more: 21 address totals and 6 feature totals.
- **Bounding boxes:** QLever tests a map box against each feature's bounding box, and Fuseki tests
  the exact polygon. With no search words over a box QLever finds more: 11 feature totals and 4
  facets. This favours QLever's times.
- **Centroids:** this QLever build leaves `geof:centroid` unbound, so its `area-sa1-centroids`
  answers have no centroids.

### Setup to disclose

- **Fuseki** is Kurrawong's fork of Apache Jena (Fuseki 6.4.0-SNAPSHOT), image
  `ghcr.io/kurrawong/fuseki-lucene-shacl:sha-ff15690`, with SHACL-driven Lucene indexes, CQL2
  filters, facets and totals in one call, tuned for this app over months (`config.ttl`). QLever is
  the stock build `adfreiburg/qlever@sha256:55466d7b…` (commit 56c68c1, a development build of
  2026-12-10), with 71 queries and 8 views written by the same team in a few days. The
  QLever queries have not yet been reviewed by QLever's developers.
- **Data:** both stores hold the same 169 million quads. QLever also holds the bounding-box triples
  and BM25 text records that `extras.py` writes (247 million triples in all). QLever's index is 18.9
  GB on disk, and Fuseki's TDB2 and Lucene indexes are 44.4 GB.
- **Memory:** QLever has 12 GB of query memory with a 2 GB result cache, and loads its views before
  it reports ready, so its cold load starts with the views in memory. Fuseki has a 6 GB heap and
  opens its Lucene indexes on first use. The rest of each 16 GB is page cache. QLever runs 2 queries
  at once (`-j 2`).
- **Text search:** QLever uses its own BM25 text index through `ts:` (no `FILTER CONTAINS` or
  regex). `extras.py` writes each word once per record, so ranking differs from Lucene's; the
  speed does not depend on it.
- **Connections:** Fuseki reuses HTTP connections and QLever gets a new one per request (below).

## National benchmark of 2026-12-16, after the query merge

This run repeats the run of 2026-12-16 above after a change to Fuseki's stored queries only: the
search and facet queries take the Lucene index as a VALUES argument (pm decision
`search-queries-by-profile`). `facet` replaces `features-facet` and `documents-facet`, and
`documents-query` with `index=reference` replaces `reference-documents-query`. The search queries
stay three (`features-query`, `addresses-query`, `documents-query`) because each joins different
properties to its hits. QLever's queries did not change.

The session is the 2026-12-15 recording with its 14 calls of the three replaced queries renamed to
the new names, with the index argument added. That is the only change in the calls the app sends.
A fresh recording was not possible: headless Chromium on the recording machine froze on the map's
WebGL, with the app before the change too. Run 49688409385 used the same snapshot, VM size, limits
and method as run 49645837452. Results are in
`pattern/kg/measurements/qlever-bench-2026-12-16-profiles/`.

The results match the earlier run within run-to-run variation, with 0 failures on both stores:

| Measure | Fuseki, before | Fuseki, after | QLever, before | QLever, after |
| --- | --- | --- | --- | --- |
| Warm p50 / p95, distinct calls (ms) | 10 / 156 | 10 / 161 | 15 / 126 | 16 / 132 |
| Throughput at 1, 4, 16 clients (calls/s) | 35, 63, 38 | 35, 63, 39 | 22, 27, 30 | 21, 25, 30 |
| Kinds whose answers agree on every call | 14 of 18 | 14 of 18 | | |

The merged kinds kept their times. Warm p50 / p95 in ms:

| Kind, before → after | Fuseki, before | Fuseki, after | QLever, before | QLever, after |
| --- | --- | --- | --- | --- |
| `features-facet` → `facet reference` | 22 / 159 | 22 / 164 | 108 / 220 | 120 / 230 |
| `documents-facet` → `facet instance` | 3 / 12 | 4 / 4 | 28 / 106 | 34 / 120 |
| `reference-documents-query` → `documents-query reference` | 2 / 3 | 2 / 3 | 19 / 22 | 21 / 24 |

The four kinds that disagree are the same as before, for the same causes: the bounding-box
difference in `facet reference` and `features-query` totals, fuzzy terms in `addresses-query`
totals, and the missing centroid in `area-sa1-centroids`.

### Query texts each store needs for this workload

The workload calls 17 stored queries. Nine run the same text on both stores. For the other eight,
the counts are:

| | Fuseki with Lucene | QLever |
| --- | --- | --- |
| Query texts | 8 stored queries: `features-query`, `addresses-query`, `documents-query`, `facet`, `features-fids`, `area-seifa-deciles`, `pattern-export-rdf`, `study-area-of-source` | 71 files: 67 written by `gen.py`, 4 by hand |
| Choosing the text for a call | none: the app names the stored query and passes values | `translate()` in `compare.mjs`, 45 lines, picks one of the 71 files from the call's arguments |
| Index-time additions | the SHACL Lucene index configuration in `config.ttl` | `extras.py` (152 lines) and 8 materialised views in `views.json` |

QLever needs one text per combination of the number of search words, the filter shape and the index, because its text
search and its filters are written into the query. A client that runs these queries therefore needs
a component that chooses the text for each call. Fuseki's `luc:query` and `luc:facet` take the
words, the filter and the index as values, so each Fuseki query is one sqlib parameterised query
for every call of its kind.

## Connections

QLever answers about 40 ms later on a reused HTTP connection (`compare.mjs` with
`KEEPALIVE_QLEVER=1`), and Fuseki answers slightly sooner on one. A proxy in front of QLever
opens a new connection per request; one in front of Fuseki reuses them.
