# QLever spatial search against bounding-box filters, ACT slice, 2026-12-16

This test measured whether QLever's own spatial search answers the app's map-box calls faster or
more exactly than the bounding-box range filters that the QLever benchmark uses
(`pattern/kg/qlever/queries/*-box.rq`). It ran on the ACT slice on one workstation. The
benchmark's queries were not changed.

## Result

QLever's spatial search gives the exact answer. On the 8 boxes for which a Fuseki ACT slice store
gave exact totals, both spatial variants match Fuseki on all 8, and the bounding-box filter matches
on 4. The spatial search is about 900 times slower for features and 300 times for addresses: a warm
median of 6.5 s against 7 ms for features, and 6.5 s against 21 ms for addresses. Its time hardly depends on the box, because QLever
parses the WKT of the national and state polygons on every call (below).

## Variants

| Variant | Box test | Box argument |
| --- | --- | --- |
| A | The benchmark's query: a range filter on the `qlv:minX`, `qlv:minY`, `qlv:maxX`, `qlv:maxY` triples that `extras.py` writes | VALUES parameters (features) or sqlib constant parameters (addresses), as in the benchmark |
| B | `FILTER (geof:sfIntersects(?wkt, ?000box))` | the sqlib constant parameter `?000box`, which sqlib writes into the text as an inline `geo:wktLiteral` |
| C | `SERVICE qlss:` with `qlss:libspatialjoin` and `qlss:joinType qlss:intersects` | a VALUES parameter `?box`, inside the SERVICE as its right-hand group |

With `VALUES ?box` outside the SERVICE, C failed: QLever requires that a spatial join between two
variables is their only connection.

The queries are in `queries/`: `features-count-*`, `features-query-*` (one page of 40) and
`addresses-count-*`. All are calls with no search words. The feature calls pass the nine layers
that the recorded session sends.

## Setup

- **Image:** `adfreiburg/qlever@sha256:55466d7b…`, as in `pattern/kg/qlever/build.sh`.
- **Data:** the ACT slice used by the benchmark runs of 2026-12-16 (8.7 million quads, 247,000 ACT
  addresses), with the bounding-box triples and text records that `extras.py` writes. The index
  was built with `--vocabulary-type on-disk-compressed-geo-split`.
- **Readable geometries:** QLever does not read the KG's `geo:asWKT` literals. They start with the
  CRS IRI `<http://www.opengis.net/def/crs/EPSG/0/7844>` and put latitude first, and
  `ql:envelopeLowerLeft` and `geof:minX` return nothing for them. `geomx.py` writes each geometry
  again without the CRS IRI and with longitude first: 255,364 geometries, as
  `S qlv:geom G . G qlv:wkt "…"^^geo:wktLiteral`. B and C test these literals.
- **Envelope view:** `view-mv-geom.json` holds the view `mv-geom` (the subject, the geometry, its
  WKT, `ql:envelopeLowerLeft` and `ql:envelopeUpperRight`), as QLever's GeoSPARQL documentation
  recommends. It was preloaded. QLever rewrote `?iri qlv:geom ?g . ?g qlv:wkt ?wkt` in B and C to
  read the view, and the spatial join read the envelope columns from it.
- **Limits:** the index was built with 4 CPUs and 12 GB (`qlever-build.json`: 42 s, peak 0.9 GB).
  The measurements ran on a server with 2 CPUs, 6 GB, 4 GB of query memory, a 1 GB result cache,
  `spatial-join-max-num-threads=1`, and one query at a time.
- **Boxes:** `boxes.json`, written by `boxes.py`. These are 28 boxes: the recorded session's four
  boxes around the ACT and its view of Australia, its two state-sized boxes moved to centre on the
  ACT, and 22 boxes of 0.0002° to 0.54° centred on ACT addresses chosen with a fixed seed.

## Times

**Warm:** each variant and box once, with QLever's result cache cleared before each call, after
one call of each variant on another box. Times are in ms, over 28 boxes.

| Query | A p50 | A p95 | B p50 | B p95 | C p50 | C p95 |
| --- | --- | --- | --- | --- | --- | --- |
| `features-count` | 7 | 9 | 6,472 | 7,798 | 6,478 | 7,765 |
| `features-query` | 7 | 9 | 6,475 | 7,802 | 6,483 | 7,807 |
| `addresses-count` | 21 | 71 | 6,490 | 7,995 | 6,493 | 8,019 |

**Cold:** before each call the server was stopped, the OS page cache dropped (as
`pattern/kg/qlever/bench.sh` does), and the server started again with its views preloaded. Three boxes:
`session-tiny` (0.0002°), `session-0.30` and `session-australia`.

Times in ms:

| Box | Query | A | B | C |
| --- | --- | --- | --- | --- |
| `session-tiny` | `features-count` | 24 | 6,516 | 6,648 |
| `session-tiny` | `features-query` | 19 | 6,513 | 6,491 |
| `session-tiny` | `addresses-count` | 27 | 6,548 | 6,688 |
| `session-0.30` | `features-count` | 15 | 6,676 | 6,658 |
| `session-0.30` | `features-query` | 17 | 6,807 | 6,645 |
| `session-0.30` | `addresses-count` | 87 | 6,735 | 6,690 |
| `session-australia` | `features-count` | 15 | 9,979 | 9,954 |
| `session-australia` | `features-query` | 16 | 9,988 | 10,149 |
| `session-australia` | `addresses-count` | 79 | 10,197 | 10,227 |

Cold times are within 0.4 s of the warm times for the same box.

B and C ran as a Spatial Join in every call: QLever's runtime information shows
`Spatial Join of ?wkt and … using intersects` with the envelope prefilter. No call fell back to a
per-row filter, and no call failed.

## Why the spatial search takes 6 s

QLever's runtime information splits the spatial join's time. Reading and parsing the geometries
takes nearly all of it, and the intersection sweep takes 40 to 270 ms:

| Box | Geometries parsed | Dropped by the envelope prefilter | Reading geometries | Sweep |
| --- | --- | --- | --- | --- |
| `session-tiny`, features | 22 | 8,353 | 6,356 ms | 39 ms |
| `act-06-0.303`, features | 5,996 | 2,379 | 6,491 ms | 62 ms |
| `session-australia`, features | 8,375 | 0 | 9,487 ms | 181 ms |
| `session-tiny`, addresses | 22 | 255,343 | 6,348 ms | 44 ms |

A box in the ACT lies inside the envelopes of Australia, New South Wales and the ACT, so the
prefilter keeps those polygons for every such box. Their WKT is large: Australia's is 44.5 MB and
New South Wales' 9.4 MB. QLever parses them again on every call, so even a box of 20 m
takes 6.3 s. For addresses, QLever joined the box with all 255,365 geometries of the view before
keeping the addresses, so the address calls also parse these polygons.

## Counts

**Against Fuseki:** `fuseki-act-answers.json` holds the totals of the word-free feature calls of
the benchmark's ACT run of 2026-12-16 (`compare.mjs`, set B), where a Fuseki ACT slice store
tested the exact polygons with `s_intersects`. A, B and C counted the same boxes with the same
layers:

| Box | Layers | Fuseki | A | B | C |
| --- | --- | --- | --- | --- | --- |
| Australia (2 boxes) | nine | 1,559 | 1,559 | 1,559 | 1,559 |
| North Queensland (2 boxes) | nine | 2 | 3 | 2 | 2 |
| Around the ACT, 0.54° (2 boxes) | `sa2` | 134 | 134 | 134 | 134 |
| In the ACT, 0.0002° (2 boxes) | `ste` | 1 | 4 | 1 | 1 |

The local Fuseki (`kg-pattern-fuseki-1`) could not answer the 28 boxes. It holds the national KG,
and its `reference` and `instance` Lucene indexes are empty (8 KB each), so `features-query`
returns no rows.

**Between the variants, over the 28 boxes:** B and C gave the same count for every box and query.
Features: A counted more than B and C in 24 of the 28 boxes, by 1 to 14 features. It agreed in the
4 boxes of state size or larger. Small boxes differ most (`act-10-0.01`: A 41, B 27), because a
small box lies inside the bounding boxes of many regions that it does not touch. Addresses: A and
B differed in 5 boxes by 1 to 3 addresses, with A higher in 4 and lower in 1. In the one case
checked (`act-01`: A 1, B 2), QLever had stored the point -35.33103172 as -35.331032 in its WKT
literal, which puts it on the box's edge, so B counted it and A did not. A is right there. QLever
keeps 6 decimal places of a point (about 0.1 m).

## Not measured

- Search words with a box. All calls here have no words.
- `features-facet` with a box.
- National data. On the national KG the left side holds more polygons, but the polygons that cost
  the time (Australia and the states) are the same.
- Faster alternatives: simplified polygons for the `aus` and `ste` layers (`ql:simplifyGeometry`),
  or the range filter followed by an exact test of the remaining features.
- Throughput, and more than one query at a time.
- Fuseki's times on these boxes.

## Files

| File | What it holds |
| --- | --- |
| `queries/` | Variants A, B and C, as parameterised queries |
| `fill.py` | Fills the parameters as sqlib does, for running outside sqlib |
| `run.py` | Runs the warm, cold and Fuseki-comparison loads and writes `results.json` |
| `results.json` | Each call's time, count and Spatial Join details (`warm`, `cold`), and the comparison with Fuseki (`fuseki`) |
| `boxes.py`, `boxes.json` | The 28 boxes |
| `fuseki-act-answers.json` | The Fuseki ACT slice totals used for the comparison |
| `geomx.py`, `view-mv-geom.json` | The readable geometries and the envelope view added to the index |
| `qlever-build.json` | The index build: times, peak memory, view rows |
