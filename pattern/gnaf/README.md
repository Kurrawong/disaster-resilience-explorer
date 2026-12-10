# G-NAF on ASGS Mesh Blocks (release ed4-gnaf-1)

This directory builds G-NAF addresses joined to ASGS Edition 4 Mesh Blocks. The pm project is
`spatial-kg-pattern`, package `gnaf-build`. The plan is at
https://claude.ai/artifact/HRtNPj5APzpFsKiqANRhto.

| Decision | What |
| --- | --- |
| `gnaf-core-plus-mb2026` | Take the G-NAF Core columns plus the 2026 Mesh Block code; keep the 2021 code |
| `gnaf-core-columns-from-full-release` | Make the Core columns from the full G-NAF release on data.gov.au |
| `gnaf-thin-stub-in-kg` | Put a stub of each principal address in the KG; read the full record from Parquet |
| `gnaf-fids-in-mesh-block-order` | Number addresses in Mesh Block fid order, then by PID |

## Build

From the repository root, with release `ed4-pattern-1` built:

```sh
just pattern::gnaf                    # all steps
just pattern::gnaf "jobs prov rdf"    # only the steps named
```

The recipe runs `pattern/gnaf/build.sh` in the tool image. `GNAF_DATA` (default `~/gnaf-data`)
holds `sources/`, `work/` and `release/`. `just pattern::index` loads the release with the others
when `$GNAF_DATA/release/ed4-gnaf-1/asgs-gnaf.nq.gz` exists.

| Step | What it does |
| --- | --- |
| `sources` | Downloads the G-NAF November 2026 GDA2020 PSV zip, extracts the tables the jobs read, and reads the Mesh Block fid and code from `mb.sop.parquet` of `ed4-pattern-1` |
| `setup` | Installs the DuckDB extensions |
| `jobs` | The three sqlib etl jobs below |
| `sop` | Writes and validates `gnaf.sop.parquet` with Esri sop 800b247 |
| `prov`, `rdf` | Provenance (`jobs/prov.json` of the repository) and the two N-Quads files |
| `verify` | `verify.sh`: writes `checks.json` and `no-mesh-block.csv` |
| `display` | Writes `gnaf/` in the stack files directory (`STACKS_OUT`) for the Area Brief: `records/<n>.parquet`, `records.json`, `points.parquet` and `gnaf.sop.parquet` |

| Job | Reads | Writes |
| --- | --- | --- |
| `gnaf-addresses` | the G-NAF tables, `mb-fids.parquet` | `gnaf.parquet`, the SOP input, and per principal address: `addr:Address`, `rdfs:label`, `pat:fid`, `dcterms:spatial` (Mesh Block), `geo:hasDefaultGeometry` with `geo:asWKT` |
| `gnaf-aliases` | `gnaf.parquet` | `skos:altLabel` on the principal, for each alias label that differs from it |
| `gnaf-mb-counts` | `gnaf.parquet` | `addr:addressCount` and `addr:principalAddressCount` on each Mesh Block |

A slice builds one or more states with its own release name, for a small end-to-end test:

```sh
STATES=ACT GNAF_RELEASE=ed4-gnaf-1-act GNAF_DATA=~/gnaf-act just pattern::gnaf
GNAF_RELEASE=ed4-gnaf-1-act GNAF_DATA=~/gnaf-act just pattern::index
```

The ACT slice (2026-12-03, cloud container) took 114 s from the extracted zip: 252,143 Core rows,
246,990 principals, 1,497,554 quads (`asgs-gnaf.nq.gz` 10.9 MB), `gnaf.sop.parquet` 9.0 MB. All 8
checks pass.

## What it writes

| File | Content |
| --- | --- |
| `gnaf.parquet` | One row per address with `CONFIDENCE > -1`, aliases included: `fid`, the 27 Core columns, `MB_2026_CODE`, `MB_MATCH_CODE`, `CONFIDENCE`. Rows in fid order, row groups of 10,000, snappy |
| `gnaf.sop.parquet` | Principal address points: `fid`, `pid`, `label`, `mb`, geometry |
| `asgs-gnaf.nq.gz` | Graphs `gnaf` and `vocab` under `https://example.org/asgs/ed4/graph/` |
| `asgs-gnaf-prov.nq.gz` | The PROV graph of the runs |

`ADDRESS_LABEL` is made by the job from the parts, in the order building name, flat, level,
number or lot, street, then locality, state and postcode. Its text can differ from Geoscape's
G-NAF Core in small ways.

## Area Brief

The Results facet has an Addresses group when the KG publishes `addresses-query`. Ticking it lists
the addresses that match the search text in the area, and draws address points from zoom 14. With
search text, the map draws only the points whose fid `addresses-fids` returns. Opening an address
runs `address`, selects its Mesh Block, and reads its G-NAF record by fid from `records/<n>.parquet`.

## Map reads

Measured 2026-12-03 in the cloud container, Node 22 and hyparquet 1.27.1 over the Area Brief
server on localhost. The national files are from release `ed4-gnaf-1`.

| View | Points | `gnaf.sop.parquet`, page index | `points.parquet`, 4,096-row groups |
| --- | --- | --- | --- |
| Civic, zoom 15 | 9,040 | 1.89 MB, 1,120 ms | 0.45 MB, 50 ms |
| Canberra centre, zoom 14 | 25,367 | 2.34 MB, 393 ms | 0.89 MB, 37 ms |
| Sydney CBD, zoom 15 | 33,424 | 1.34 MB, 1,691 ms | 0.61 MB, 36 ms |
| Sydney CBD, zoom 16 | 10,464 | 1.22 MB, 322 ms | 0.44 MB, 22 ms |
| Melbourne CBD, zoom 15 | 48,328 | not read: 376,832 candidate rows | 0.61 MB, 41 ms |

- sop 800b247 writes points with geodisplay type `z`, which the vendored SOP reader (XZ polygons
  and lines only) does not read, and pages of 24,576 rows. Page pruning on x and y leaves 147,000
  to 377,000 candidate rows for a street view.
- `points.parquet` is 236 MB for 15,133,268 points, with a 1.0 MB footer read once.
- A G-NAF record read is 249 KB for the first record in a file of 100,000 fids, then 85 KB.

## Index and queries

`pattern/kg/config.ttl` has a third Lucene index, `addresses`, with one document per
`addr:Address`: label and alias labels, fid, Mesh Block, the areas that hold the Mesh Block (SA1 to
state, suburb, council) and the point. The stored queries are `addresses-query`, `addresses-fids`
and `address` in `pattern/kg/queries/`.

## Measured, 2026-12-03

Cloud container, 4 cores, 15 GB RAM, sqlib `b103ecd`, G-NAF November 2026 (zip SHA-256
`e3e7b2ba…`, 1,729,231,216 bytes).

- 17,035,328 address rows in G-NAF; 15,977,619 with `CONFIDENCE > -1` are in `gnaf.parquet`
  (656.5 MB, 1,561 row groups). 15,133,268 are principals, 844,351 are aliases.
- Every principal has a point and a 2026 Mesh Block that is in `ed4-pattern-1`, so
  `no-mesh-block.csv` is empty. 337,383 Mesh Blocks hold at least one address.
- `asgs-gnaf.nq.gz` is 712.5 MB with 92,318,598 quads: 6 per principal, 844,215 alias labels and
  674,766 Mesh Block counts. I have not loaded it into TDB2. From the measured 240 to 290 bytes per
  quad of the other releases, I expect 22 to 27 GB.
- Job times: `gnaf-addresses` 793 s (the joins spill about 17 GB to disk under an 8 GB DuckDB
  limit), `gnaf-mb-counts` 5 s, `gnaf-aliases` 11 s, `rdf` 123 s, `verify` 23 s, `sop` 38 s.
- `gnaf.sop.parquet` is 609.3 MB with 15,133,268 points; `sop validate` reports 0 errors and 0
  warnings.
