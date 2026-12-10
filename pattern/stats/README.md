# asgs-stats-build

Release `ed4-stats-1` of pm project `spatial-kg-pattern` (decision `stats-release-ed4-stats-1`):

- the ASGS Edition 3 (2021) to Edition 4 (2026) crosswalk for Mesh Blocks, SA1 to SA4 and GCCSA,
- ABS and AIHW statistics on their published regions, with the classification text they count by,
- the Queensland Heritage Register,
- a simplified geometry for each Ed4 SAL and LGA, so the `features` index can return suburbs and
  councils as name results.

SAL and LGA correspondences are in release `ed4-text-1` (`pattern/text`).

## Rebuild

From the repository root, with release `ed4-pattern-1` built:

```sh
just pattern::stats                         # all steps, about 3 min once the sources (650 MB) are downloaded
just pattern::stats "jobs prov rdf verify"  # only the steps named
ONLY="mort occurs" just pattern::stats jobs # only some jobs
```

The recipe runs `pattern/stats/build.sh` in the tool image (`asgs-pattern-tools:local`, sqlib with
DuckDB spatial and excel). `STATS_DATA` (default `~/stats-data`) holds `sources/`, `work/` and
`release/`. `just pattern::index` loads the release beside the other three when
`$STATS_DATA/release/ed4-stats-1/asgs-stats.nq.gz` exists.

| Step | What it does |
| --- | --- |
| `sources` | Downloads the files below once, extracts the Census tables, converts the ANZSIC page and the QHR XML to JSON Lines (`scripts/anzsic.py`, `scripts/qhr.py`, no text changed), writes `data/sources.json` |
| `setup` | Installs the DuckDB extensions |
| `jobs` | The 33 sqlib etl jobs below |
| `prov`, `rdf` | Provenance (`jobs/prov.json` of the repository) and the two N-Quads files |
| `display` | Job `display`: the statistics display files for the Area Brief map (see "Display files"), to the release and to `stats/` in the ed4-pattern-1 stacks directory |
| `verify` | `verify.sh`: writes `checks.json` and `unresolved.csv` |
| `upload` | As for `ed4-places-1` (`pattern/text/README.md`) |

## Sources

| Source | Licence | Unit | Jobs |
| --- | --- | --- | --- |
| ABS correspondences `CG_{MB,SA1,SA2,SA3,SA4,GCCSA,LGA}_2021_*_2026.csv` | CC BY 4.0 | Ed3 to Ed4 | `cg-*`, `occurs` |
| ABS Census 2021 GCP DataPacks, SA1, SA2 and LGA (tables G01, G04, G08, G13, G18, G19, G54, G60) | CC BY 4.0 | Ed3 SA1, SA2, LGA | `gcp-*`, `class-gcp` |
| ABS Census 2021 Mesh Block counts (usual resident persons and dwellings) | CC BY 4.0 | Ed3 MB | `mb-counts` |
| ABS Counts of Australian Businesses, data cube 8, June 2025 | CC BY 4.0 | Ed3 SA2 | `cabee` |
| ABS SEIFA 2021, SA2 and LGA indexes | CC BY 4.0 | Ed3 SA2, LGA | `seifa` |
| ABS Regional population 2024-25, data cube 1 | CC BY 4.0 | Ed3 SA2 | `erp` |
| ABS Building approvals, SA2, 2025-26 | CC BY 4.0 | Ed3 SA2 | `building`, `class-building` |
| AIHW MORT books 2020-2024, SA3 and LGA | CC BY 4.0 | Ed3 SA3, LGA | `mort`, `class-cause` |
| ABS OSCA 2024 descriptions and OSCA to ANZSCO correspondence | CC BY 4.0 | | `class-anzsco` |
| ABS ANZSIC 2006 division definitions (web page) | CC BY 4.0 | | `class-anzsic` |
| Queensland Heritage Register XML export | CC BY 4.0 | place | `qhr-places` |
| ABS SAL and LGA 2026 allocation files, `mb.parquet` of `ed4-pattern-1` | CC BY 4.0 | Ed4 SAL, LGA | `sal-geometry`, `lga-geometry` |

Left out: PHIDU Social Health Atlas (CC BY-NC-SA 3.0 AU) and AEDC tables (non-commercial, no
alteration), because a public demo that markets services is commercial use under those terms
(decision `stats-leave-out-phidu-aedc`); the POA, SED and DZN
correspondences, whose Ed4 regions are not in the KG; the NSW State Heritage Register, which
publishes no text; the WA State Register, under a custom licence.

## What it writes

`asgs-stats.nq.gz`, graphs under `https://example.org/asgs/ed4/graph/`, in the terms of
`vocab/stats.ttl`:

| Graph | Content |
| --- | --- |
| `crosswalk` | `<ed3/{level}/{code}>` as `asgs:Edition3Region` with `asgs:levelClass`, `asgs:mapsTo` where the ratio is 0.5 or more, and every correspondence row as `asgs:Correspondence` with `asgs:ratioFromTo` and the quality flags |
| `statistics` | `qb:Observation` with `qb:dataSet`, `stat:region` (the publisher's region), `stat:item`, `stat:measure`, `stat:period`, `stat:value`; zeros not written |
| `classifications` | `stat:ClassificationItem` with `dcterms:title`, `dcterms:description`, `schema:text`, and `stat:occursIn` each Ed4 SA1, SA2, SA3 or LGA with a non-zero observation |
| `qld-heritage` | `plc:QueenslandHeritagePlace` (also `plc:HeritagePlace`) with significance, physical description, history, and `dcterms:spatial` to a SAL or LGA |
| `sal-lga-geometry` | `pat:SearchRegion` with `pat:layer` and `geo:hasDefaultGeometry` for each Ed4 SAL and LGA with Mesh Block polygons |
| `vocab` | `vocab/stats.ttl`: datasets, measures, schemes, the SEIFA index items |

Every `stat:Measure` has a `stat:kind` (count, rate, score, decile, rank), and every `qb:DataSet`
its published levels (`stat:level`, ASGS level classes) and `stat:complete` (decisions
`stats-viewer-measure-kind`, `stats-measure-kind-literals`). Job `gcp-totals` writes the Tot cell of
G04, G08, G13, G18, G19, G54 and G60 as a `stat:TableTotal` of the item's dataset (no `stat:item`), and G01 total
persons as dataset `census2021-persons`; `mb-counts` writes persons and dwellings per Ed3 Mesh
Block as dataset `census2021-mesh-blocks` (decision `stats-denominators-table-totals`).

Jobs `gcp-age` and `gcp-assistance` (decision `stats-census-age-assistance-cells`) write G04 persons
in the 21 five-year age groups (scheme `age`), and G18 persons who need assistance with core
activities, in all and in each of the 11 age groups (scheme `assistance`). The item codes are
zero-padded (`065_069`, `100_ov`), so the display columns sort by age.

Job `gcp-health-conditions` (decision `stats-g19-health-conditions-dataset`) writes G19 persons with
each of 11 long-term health conditions as dataset `census2021-health-conditions` (scheme `health`),
from tables G19B and G19C. A person can report several conditions, so the items do not sum to the
table total, which is G19C `P_Tot_Tot`.

An Ed4 estimate of a count is the sum of `stat:value` times `asgs:ratioFromTo` over the
correspondence rows into that region; the stored query `region-statistics` returns the rows. The
sum is not valid for rates, deciles or index scores.

## Measured, 2026-11-27

| Job | Rows |
| --- | ---: |
| cg-mb, cg-sa1, cg-sa2, cg-sa3, cg-sa4, cg-gccsa | 375,119; 63,547; 2,581; 368; 108; 35 |
| gcp-occupation, gcp-industry, gcp-language, gcp-ancestry | 488,601; 908,610; 556,436; 1,030,960 |
| cabee, seifa, erp, building, mort | 152,555; 23,228; 17,150; 37,125; 76,860 |
| class-anzsco, class-anzsic, class-gcp, class-cause, class-building | 8; 19; 69; 94; 33 |
| occurs | 3,030,323 |
| qhr-places | 2,561 (1,797 places, one row per alternate name) |
| sal-geometry, lga-geometry | 15,358; 548 |

- `asgs-stats.nq.gz` is 163 MB with 32,750,433 quads: statistics 23,023,525, crosswalk 6,565,101
  (the MB file alone is 375,120 rows), classifications 3,032,013, sal-lga-geometry 95,436,
  qld-heritage 34,146, vocab 212.
- With G04 and G18 (2026-12-03, monstera): 5,711,997 observations (gcp-age 1,110,486,
  gcp-assistance 311,385, gcp-totals 443,645); occurs 4,448,162; `asgs-stats.nq.gz` 237 MB with
  50,493,485 quads. All 51 checks pass. Jobs 200 s, the whole build 4.3 min. With the other three
  releases the store holds 67,264,823 quads: xloader 958 s with 2 threads, indexer 360 s, TDB2
  15.4 GB. Fuseki was down 15 s for the volume swap.
- With G13 by English proficiency (2026-12-07, monstera): job `gcp-language-english` 118,092
  observations on 34,160 Ed3 regions; all 53 checks pass. With the other four releases (ACT G-NAF
  included) the store holds 69,898,414 quads: xloader 793 s, indexer 426 s, TDB2 16.0 GB. Fuseki was
  down 16 s for the volume swap.
- With G19 long-term health conditions (2026-12-10, monstera): the four jobs that change, alone,
  took 71 s, RDF 53 s and the checks 13 s, 2 min 17 s in all. `gcp-health-conditions` wrote 589,640
  observations nationally; the build holds 6,527,209 observations and `asgs-stats.nq.gz` is 265 MB.
  All 55 checks pass. The KG was not rebuilt: only the Qld and ACT G19 rows (924,560 quads, 132,080
  observations, cut from `asgs-stats.nq.gz` by region code 3 or 8) were appended to a copy of the
  store with `tdb2.tdbloader --loader=phased`: copy 80 s, append 351 s, and Fuseki was down 103 s for
  the volume swap. `kg/area-check.mjs` on six Qld and ACT SA2s passes for every G19 row.
- With the denominators (2026-11-27, later): 4,163,164 observations (gcp-totals 316,683, mb-counts
  554,956); 55,004,667 quads in the store; xloader 633 s, indexer 350 s. All 47 checks pass. 44
  regions have item cells but a table total perturbed to 0; their items sum to under 10.
- Before the denominators, all 38 checks in `checks.json` passed. 3,291,525 observations, 2,743,099 of them Census cells at
  SA1 (decision `stats-census-sa1`); every observation region is an Ed3 region of a correspondence
  file, and every item a classification item.
- With the other three releases the store holds 49.5M quads: xloader 569 s, TDB2 11.7 GB,
  indexer 341 s (`pattern/kg/measurements/load.json`). `KG_VOLUME=kg-fuseki-next just
  pattern::index` builds it beside the running store, and `pattern/kg/swap-volume.sh
  kg-fuseki-next` swaps it in; Fuseki was down 16 s.
- QHR: 1,452 places link by suburb name and 345 by council name; none fall back to the state.
- 19 SALs and 19 LGAs have no Mesh Block polygon (no usual address, migratory, outside
  Australia) and get no geometry.

## Display files

Job `display` (decision `stats-display-parquet`) writes the files the Area Brief statistics map reads
with hyparquet. They are a display product: the KG keeps the observations on their Ed3 regions.

| File | Rows | Columns |
| --- | --- | --- |
| `<dataset>-<level>.parquet` (56 files) | Ed4 regions of the level, by fid | one per item and measure (`anzsco_1.persons`), the Ed4 estimate; `den`, the table total |
| `regions-<level>.parquet` (SA1 to state) | Ed4 regions | `parent` (fid one level up), `rows` (Ed3 rows), `q` (worst quality: 1 Good, 2 Acceptable, 3 Poor), `persons` (G01), `km2`, `popkm2` (Mesh Blocks with usual residents), `npool` |
| `dots.parquet` | 2,485,245 points, by SA1 code, row groups of 8,192 | `s` (Ed4 SA1 fid), `x`, `y`: about one point per 10 usual residents (1 to 30 per Mesh Block), random inside populated Mesh Blocks |
| `columns.json` | 1,675 | dataset, level, file, column, item, measure, kind, Australian value and table total |

A count at a published level is the sum of value × ratio over the Ed3 rows; any other kind takes
the Ed3 region with the largest ratio of 0.5 or more. SA3, SA4 and state counts are sums of the
Ed4 values one level down from the finest published level. A Mesh Block's area is its area in
degrees scaled at its mid latitude: the sqlib DuckDB sandbox locks the axis-order setting that
`ST_Area_Spheroid` needs. 58 files, 24 MB, 5 s on monstera (2026-12-03).

Checked against the ABS on 2026-11-27: Managers are 13.7% of employed persons in Australia
(1,644,884 of 12,038,149), and the Ed4 states hold 7,668,237 km².

## Found on the way

- AIHW MORT names a cause group differently in Table 2 and in its LCOD sheet ("Dementia including
  Alzheimer's disease" against "Dementia and Alzheimer’s disease") and orders the ICD-10 codes
  differently in one row. `mort` and `class-cause` match on the set of codes.
- The MORT LGA workbook has rows `LGA99888` (Unknown/missing) and `LGA99999` (Australia (total));
  they are left out.
- `CG_SA3_2021_SA3_2026.csv` starts with a byte order mark; DuckDB reads its header correctly.
- The Mesh Block counts workbook splits NSW, Victoria and Queensland over two sheets each
  (`Table 1` and `Table 1.1`), twelve sheets in all; its persons sum to 25,418,422 against the G01
  25,422,788 (both perturbed).
- QHR detail pages (`apps.des.qld.gov.au/heritage-register/detail/?id=`) redirect to the register's
  home page, and `qhr.detsi.qld.gov.au` failed its TLS check on 2026-11-27, so `schema:url` is the
  data.qld.gov.au dataset page.
