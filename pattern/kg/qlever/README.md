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
| `gen.py` | Writes `queries/`, the parameterised QLever queries that answer the app's search, facet and SEIFA calls. |
| `compare.mjs CALLS.json [REPS]` | Runs a recorded app session against both stores through sqlib's `/substitute`, and writes the answers' agreement and the times. |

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

## Connections

QLever answers about 40 ms later on a reused HTTP connection (`compare.mjs` with
`KEEPALIVE_QLEVER=1`), and Fuseki answers slightly sooner on one. A proxy in front of QLever
opens a new connection per request; one in front of Fuseki reuses them.
