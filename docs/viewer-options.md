# Viewer options: static export and SPARQL in the browser

pm package `wp-viewer-options`, contract r1. Decisions: `dec-two-viewer-options`,
`dec-skos-to-sa2`, `dec-viewer-vite-wrybill`.

Both viewers draw the AUS to SA2 hierarchy with wrybill, from the SKOS that the
level jobs now write next to `geo:sfWithin`.

| | A: static export | B: SPARQL in the browser |
| --- | --- | --- |
| File | `dist/viewer.html` | `dist/sparql/sparql.html` and the files beside it |
| Data | SELECT results as JSON, and the SKOS as Turtle, both in the page | the N-Quads, loaded into Oxigraph (WebAssembly) in the page |
| Who queries | `sqlib query`, at build time | Oxigraph, in the browser, at run time |
| wrybill | `parseTurtle` over the bundled Turtle | wrybill's own scheme queries, through an Oxigraph `Runner` (`web/src/sparql.ts`) |
| Free SPARQL | no | yes, against the full data, provenance included |

## Measurements

Headless Chromium in the build container, files served from localhost, so
downloads are near zero. On a real network, add the download time for the sizes shown.

| | A | B core (AUS to SA2) | B full (AUS to SA1) |
| --- | --- | --- | --- |
| Download | 7.2 MB, one file | 0.22 MB data, 4.0 MB WASM, 0.18 MB script | 2.6 MB data, 4.0 MB WASM, 0.18 MB script |
| Decompress | none | 0.06 s (6.7 MB of N-Quads) | 2.9 to 3.7 s (102 MB of N-Quads) |
| Load into the store | none | 0.3 s (40,414 quads) | 5.0 to 5.2 s (611,745 quads) |
| wrybill builds the tree | 0.5 s | 0.7 s (its queries) | 0.8 s (its queries) |
| Page usable | 1.3 s | 1.9 to 2.3 s | 9.4 to 11.3 s |
| Memory | small | small | 148 MB JS heap, plus the store (a Node test of the same load used 570 MB) |
| A query | none | 18 to 77 ms | 18 to 77 ms |

The elk layout script (1.4 MB) loads only for wrybill's layered layout.
The artifact host serves only text supporting files, so B's data is published as base64 of the gzip file
(`*.nq.gz.b64.txt`, a third larger).

## What the numbers say

- A is the fastest to open and needs no WebAssembly. Each view is fixed when the page is built.
- B core costs about one more second than A and gives full SPARQL over AUS to SA2 and the provenance.
- B full is slow to open because of the 102 MB of N-Quads text: decompressing and parsing it is 80% of
  the time. SA1 is 95% of the quads.

## Ways to close the gap

- Load B core first, then the SA1s of one state when a user opens it (one file per state).
- Do the decompress and load in a Web Worker, so the page responds while it loads.
- Ship a smaller encoding than N-Quads text, for example the per-region JSON of A for display, with
  Oxigraph only for queries. This fits the hybrid model: a web-friendly format keyed by IRI for display,
  and the KG for queries and spatial operations.

## Option C: through sqlib, with Jena Fuseki and Lucene (chosen)

Decisions: `dec-viewer-via-sqlib-http` (supersedes `dec-two-viewer-options`), `dec-fuseki-lucene-image`,
`dec-sfwithin-not-in-paths`. Package `wp-viewer-sqlib-http`.

```mermaid
flowchart LR
  V[web/sqlib.html] -->|POST /execute, query id + arguments| S[sqlib API]
  S -->|SPARQL| F[Fuseki TDB2, union default graph]
  F --- L[Lucene index: label, code, level, parent]
  B[deploy/bootstrap-sqlib.mjs] -->|backend, library, 18 queries| S
  W[wrybill canvas] -->|SqlibRunner: wrybill-* queries| S
```

- `deploy/compose.yaml` runs Fuseki (`ghcr.io/kurrawong/fuseki-lucene-shacl`) and sqlib.
- `deploy/load-fuseki.sh` loads `asgs-ed4.nq` with `tdb2.tdbloader` and builds the Lucene index offline.
- `deploy/bootstrap-sqlib.mjs` registers the Fuseki backend, the library `urn:asgs-rdf:library:viewer`,
  the viewer queries in `deploy/queries/` and wrybill's named queries.
- `web/sqlib.html` asks for the sqlib API URL, then runs every view as a saved query by id. The Query log
  tab lists each call with its time and sqlib's database time.

Measured in the build container (Chromium, sqlib and Fuseki in Docker on the same machine):

| Step | Time |
| --- | --- |
| Load 611,745 quads into TDB2 | 15 s |
| Build the Lucene index (66,578 regions) | 21 s |
| Page open (no data download) | under 0.5 s; script 0.2 MB, elk 1.4 MB only for the layered layout |
| Connect (level counts over all regions) | 0.6 to 1.6 s |
| Lucene search as you type | 50 to 110 ms |
| One region: triples, parents, children, child count, provenance (5 queries) | 150 to 460 ms |
| wrybill canvas, 3,093 concepts in 5 queries | 0.9 to 2.1 s |

### Finding: geo:sfWithin on Fuseki

The Fuseki image treats a constant `geo:sfWithin` in a triple pattern or property path as a GeoSPARQL
function, which needs geometries, so it matched nothing on the asserted hierarchy. The queries match it
as a variable predicate (`?child ?within ?region FILTER (?within = geo:sfWithin)`) and walk up with
`skos:broader`. Oxigraph (options A and B) has no such rewrite.
