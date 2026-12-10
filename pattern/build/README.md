# asgs-pattern-build

Package `asgs-pattern-build` of pm project `spatial-kg-pattern`. It builds release
`ed4-pattern-1`: ASGS Edition 4 from AUS down to Mesh Block as RDF for Jena, plus SOP
files, rHEALPix cell overviews and a cover table for range reads. The design is
https://claude.ai/artifact/QRYvQUH61heqMsM19rJ64r (draft 5).

## Rebuild

From the repository root, with the recipes in `pattern/justfile`. Every step runs in Docker, so
the host needs bash, git, gzip, just and Docker.

```sh
just pattern::setup                  # tool image, sqlib server image, web page
just pattern::build                  # all steps, about 25 min
just pattern::build cells cover      # only the steps named
just pattern::verify                 # the checks again
```

The tool image `asgs-pattern-tools:local` (`pattern/docker/tools.Dockerfile`) holds the sqlib
CLI built from the `SQLIB` checkout (default `../sqlib`, at b9608ea or later), Esri's sop at
800b247 (Apache-2.0) built twice, Python 3.13 with `requirements.txt`, and the DuckDB spatial
and excel extensions for both DuckDB builds. The second sop build has
`sop-validate-hashset.patch`, which `verify` uses only where 800b247 validate times out.
`PATTERN_DATA` (default `~/pattern-data`) is mounted at `/data` and holds the sources, the work
directory and the release.

`build.sh` runs without Docker too: `DATA`, `RELEASE`, `SQLIB`, `SOP` and `SOP_PATCHED` override
the defaults at its top, and `STEPS="cells cover"` runs only those steps.

## What it writes

Release `$PATTERN_DATA/release/ed4-pattern-1/`, checked by `verify/verify.py`
and marked `READY` on 2026-11-22 at 15:55 UTC.

| File | What it is |
| --- | --- |
| `asgs-pattern.nq.gz` | graphs `data`, `vocab`, `geometry`, `pattern` under `https://example.org/asgs/ed4/graph/`, loaded into the KG |
| `asgs-pattern-prov.nq.gz` | graph `prov` alone, kept out of the KG (dec-pattern-prov-sidecar) |
| `prov.json` | the prov rows by layer, read by the map popup |
| `<layer>.parquet` | full-resolution polygons, GeoParquet 1.1, fid order, row groups of 1,000, for downloads (dec-pattern-downloads-by-fid) |
| `<layer>.sop.parquet` | one per layer, `aus ste gccsa sa4 sa3 sa2 sa1 mb`: `fid` (int32), `code`, `label`, `parent`, `geometry` (WKB, EPSG:4326 label on GDA2020 values), and the writer's `geokey` and `geolod` |
| `cells-<layer>-r<res>.sop.parquet` | res 4 to 8: `cell`, `res`, `count`, cell polygon |
| `cells-r<res>.sop.parquet` | res 4 to 8: every cell that holds a representative point of any layer |
| `cover-r6.parquet` | `layer`, `fid`, `cell`, `fraction` (zstd; not read by the map) |
| `manifest.json` | files with bytes, SHA-256, rows and codec; layers; Hilbert bounds; tools; steps |
| `PARTIAL-<step>`, `READY-sa2`, `READY` | progress markers; `READY` last |

`READY-sa2` names an earlier AUS to SA2 stage, `$PATTERN_DATA/stage/ed4-pattern-1-sa2/asgs-pattern.nq.gz`
(117 MB, no bbox triples), verified before it was written.

The pattern graph adds, per region: `pat:fid`, `pat:layer`, and for regions with geometry
`pat:cell` (rHEALPix resolution 10), `pat:cell5` to `pat:cell8`, `pat:minLon`, `pat:minLat`,
`pat:maxLon`, `pat:maxLat` (4 decimals, rounded outward) and `geo:hasDefaultGeometry`; and
`skos:broaderTransitive` to every ancestor. The vocabulary for them is `vocab/pattern.ttl`.

## Measured, 2026-11-22

| Layer | Regions | With geometry | fids without geometry | SOP file | Cover rows | Skipped in cover |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| aus | 2 | 1 | 1 | 33.4 MB | 0 | 1 |
| ste | 10 | 9 | 1 | 37.1 MB | 2,199 | 5 |
| gccsa | 35 | 16 | 19 | 38.8 MB | 2,647 | 5 |
| sa4 | 108 | 89 | 19 | 51.4 MB | 12,848 | 6 |
| sa3 | 367 | 348 | 19 | 62.8 MB | 23,830 | 10 |
| sa2 | 2,571 | 2,552 | 19 | 90.9 MB | 48,743 | 5 |
| sa1 | 63,485 | 63,451 | 34 | 195.7 MB | 142,105 | 0 |
| mb | 374,917 | 374,803 | 114 | 408.1 MB | 495,167 | 0 |

- Every region count equals the row count of its ABS workbook (openpyxl): 441,495 regions.
- `asgs-pattern.nq.gz` is 409.3 MB with 13,625,222 quads: data 3,985,597, geometry
  1,323,807, pattern 8,315,736, vocab 82. `asgs-pattern-prov.nq.gz` (9.9 KB) holds the 729
  prov quads; `prov.json` (39.5 KB) has their 164 rows by layer.
- Union cell files: 637 cells at r4, 2,994 at r5, 11,496 at r6, 33,602 at r7, 67,029 at r8
  (5.8 MB at r8). The per-layer MB file at r8 is 5.5 MB.
- `cover-r6.parquet`: 727,539 rows, 6.4 MB, 441,237 features covered, 32 skipped (more
  than 2,000 cells; listed with counts in the manifest). 49,952 resolution-6 cells intersect
  AUS. Each covered feature's fractions sum to 1 within 1e-6.
- Step times of the final run, in seconds: features and RDF AUS to SA2 40, SA1 and MB 145,
  cells 22, cover 460, N-Quads 39, manifest 4, verify 492. The SOP files of the layers took
  23 s (AUS to SA2) and 25 s (SA1, MB) in the earlier run, and were not rewritten.
  `manifest.json` lists every run of every step, including the earlier ones.
- Tools: sqlib 124bd32 (sqlib 0df65f9 gives the same N-Triples), sop 800b247 (built with cargo 1.97, not the pinned 1.91),
  rhealpixdggs 1.0.0, DuckDB 2.0.1 (Python), shapely 2.2.0, pyproj 3.8.0, pyarrow 26.0.1.

## Found on the way

- sqlib after b9608ea (#230) refuses the asgs-rdf jobs (`nullPolicy: skipRow`, renamed
  columns). Release ed4-pattern-1 was built on sqlib 124bd32, the commit before it. The jobs
  now do both in their SQL (`WHERE col IS NOT NULL`, `col AS name`). On sqlib 0df65f9 (main,
  2026-11-23) all 25 jobs give the same sorted N-Triples as on 124bd32.
- `sop write --covering` writes files that `sop validate` rejects (SOP-EXTENT-001,
  "missing Arrow column bbox"). The files have no bbox column.
- `sop validate` at 800b247 is quadratic in a polygon's vertex count: it ran 10 minutes on
  `aus.sop.parquet` (1.66 M vertices) without finishing. `sop-validate-hashset.patch` makes
  the lookup a hash set; that build validated it in 6 s. The verifier runs 800b247 first, with
  a 120 s limit, and uses the patched build only past it: aus, ste and gccsa. The writer is
  the unpatched 800b247.
- With each file's own extent, `cells-gccsa-r5` and `-r6` failed `sop validate` (SOP-XZ-004,
  XZ code off by one). The cell files use the fixed extent 95.5,-46.5,170.5,-7.5.
- At 0.01 degree densification, 7 small features had cover fractions summing to 1.000001 to
  1.000005. At 0.001 degree all sum to 1 within 1e-6.

## Not checked

- No client has read the files here; `pattern-web` and `pattern-kg` do that.
- `sop` is not byte-deterministic (s32 found row-group order changes), so a rebuild gives
  other SHA-256 values for the SOP files with the same content.
- The cell polygons are checked on 200 sampled cells per resolution, not all.
- The fid order is checked for 0..n-1 and agreement with the SOP file, not recomputed from
  `ST_Hilbert`.
- GDA2020 coordinates are used as WGS84 for cells and for the EPSG:4326 label of the SOP
  geometry; the difference (under 2 m) is not measured here.
- The cover areas use EPSG:3577 (GDA94 Albers) on GDA2020 coordinates, no datum shift.
