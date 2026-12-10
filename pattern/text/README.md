# asgs-text-build

Packages P1 `asgs-sal-lga` and P2 `asgs-wikipedia-text` of pm project `spatial-kg-pattern`.
They build release `ed4-text-1`: Suburbs and Localities (SAL) and Local Government Areas (LGA)
as ASGS Edition 4 regions, and 12,400 English Wikipedia articles linked to them. The plan is
https://claude.ai/artifact/5uw2nH4cAtxqcgRqKEdsEY (work breakdown rows P1 and P2). P3 (Fuseki
load and the Lucene documents index) reads this release and runs on the Mac.

## Rebuild

From the repository root:

```sh
just pattern::text                       # all steps, about 9 min
just pattern::text "p1 wiki prov rdf verify"   # only the steps named
```

The recipe runs `pattern/text/build.sh` on the host, without Docker. It needs Node 22, Python 3,
curl, jq, gzip and a built sqlib checkout (`SQLIB`, default `../sqlib`, built with
`pnpm --filter "@sparql-query-lib/cli..." build`). `TEXT_DATA` (default `~/text-data`) holds
`sources/`, `work/` and `release/`. The `upload` step needs `ASGS_BLOB_ACCOUNT`,
`ASGS_BLOB_RAW_SAS` and `ASGS_BLOB_DERIVED_SAS` (`just pattern::stacks::azure-sas`).

| Step | What it does |
| --- | --- |
| `sources` | Downloads the ABS files, runs `queries/wikidata-asgs-articles.rq` once, lists the Hugging Face shards, writes `data/sources.json` |
| `setup` | Installs the DuckDB httpfs, json and excel extensions |
| `p1` | 8 sqlib jobs: `sal`, `lga`, `sal-mb`, `lga-mb`, `sal-overlap`, `lga-overlap`, `sal-corr`, `lga-corr` |
| `extract` | Job `wiki-extract`: reads the 86 English shards over HTTP and keeps the selected rows in `out/wiki/articles.parquet` |
| `wiki` | 4 sqlib jobs: `wiki-articles`, `wiki-sections`, `wiki-regions`, `wiki-mentions` |
| `prov` | asgs-rdf `jobs/prov.json` and `jobs/blob-prov.json` over the run reports |
| `rdf` | Writes `asgs-text.nq.gz` and `asgs-text-prov.nq.gz` |
| `verify` | `verify.sh`: the checks below, to `checks.json` |
| `upload` | Sources and the culled shard rows to blob container `raw`, job outputs and the release to `derived` (`scripts/blob.sh`) |

Each job is a DuckDB SQL file, a CONSTRUCT template and a JSON job file in `jobs/`, as in
`pattern/build/jobs/`. `scripts/enrich.mjs` adds the source, its SHA-256, the sqlib commit, the
package and the decisions to each run report. The decisions are in `decisions.json` and in pm
project `spatial-kg-pattern`.

## What it writes

| File | What it is |
| --- | --- |
| `asgs-text.nq.gz` | Graphs `sal-lga`, `correspondence`, `wikipedia` and `vocab` under `https://example.org/asgs/ed4/graph/` |
| `asgs-text-prov.nq.gz` | Graph `prov`: one `prov:Activity` per job, its source with URL and SHA-256, its decisions, and the raw and derived blob copies |
| `wiki-articles.parquet` | The 12,853 selected dataset rows (12,400 articles) as read from the shards, zstd. The same file is the culled original in `raw/huggingface-structured-wikipedia/<date>/enwiki-asgs-selected.parquet` |
| `wiki-unlinked.csv` | Articles with no Ed4 region link, with their ASGS 2021 code |
| `wiki-missing.csv` | Articles that Wikidata names and the dataset does not hold, with their codes |
| `checks.json` | The result of each check |

The model, in the terms of `vocab/text.ttl`:

- `<ed4/sal/{code}>` and `<ed4/lga/{code}>`: `asgs:SuburbAndLocality` or
  `asgs:LocalGovernmentArea`, with label, code, Mesh Block count, area (sum of the MB areas) and
  `geo:sfWithin` the state. Each MB has `geo:sfWithin` its SAL and its LGA.
- `asgs:overlaps` from each SAL or LGA to each SA1, SA2, SA3 and SA4 that shares an MB with it,
  and an `asgs:Overlap` node with the shared MB count, the shared area and `asgs:areaFraction`
  (shared area over the SAL or LGA area).
- `<ed3/sal/{code}>` and `<ed3/lga/{code}>` (Edition 3): every correspondence row as an
  `asgs:Correspondence` with `RATIO_FROM_TO` and the quality flags, and `asgs:mapsTo` where the
  ratio is 0.5 or more.
- `<text/wikipedia/{QID}>`: `txt:WikipediaArticle` with `dcterms:title`, `dcterms:abstract`,
  `schema:articleBody` (every paragraph and list item, in order), `schema:version` (the
  revision), `prov:wasDerivedFrom` the revision URL (`?oldid=`), `dcterms:license`,
  `schema:about` the Wikidata item, `txt:asgs2021Region` the P10112 region,
  `dcterms:spatial` the Ed4 SAL or LGA, `schema:hasPart` its top-level sections
  (`txt:ArticleSection` with heading, order and text) and `schema:mentions` other selected
  articles that it links to.

## Measured, 2026-11-24

| Job | Rows | Triples | Time |
| --- | ---: | ---: | ---: |
| sal | 15,377 | 122,997 | 3.4 s |
| lga | 567 | 4,517 | 3.0 s |
| sal-mb | 374,917 | 374,917 | 6.4 s |
| lga-mb | 374,917 | 374,917 | 6.1 s |
| sal-overlap | 124,167 | 868,987 | 13.3 s |
| lga-overlap | 68,896 | 482,090 | 10.7 s |
| sal-corr | 15,488 | 216,020 | 1.6 s |
| lga-corr | 571 | 7,964 | 0.6 s |
| wiki-extract | 85 shards | 256 | 419 s |
| wiki-articles | 12,400 | 196,604 | 5.3 s |
| wiki-sections | 52,878 | 317,268 | 5.3 s |
| wiki-regions | 13,961 | 57,463 | 2.1 s |
| wiki-mentions | 50,139 | 50,139 | 1.7 s |

- `asgs-text.nq.gz` is 45.7 MB with 3,073,955 quads: sal-lga 2,228,425, correspondence
  223,984, wikipedia 621,474, vocab 72. `asgs-text-prov.nq.gz` holds 623 quads.
- Every one of the 15,377 SALs and 567 LGAs overlaps at least one SA2. SAL 10001 (Aarons Pass)
  overlaps one SA2, 103031073, through 5 MBs, area fraction 1.
- Every Ed3 SAL and LGA code in the two correspondence files maps to an Ed4 code with ratio
  0.5 or more.
- Wikidata returned 12,459 articles (11,847 SAL, 541 LGA and 1,633 UCL items; 32,421 rows).
  The dataset holds 12,400 of them. 12,332 link to an Ed4 SAL or LGA: 99.45% of those loaded,
  98.98% of those selected. The 68 unlinked articles all carry only a UCL code
  (dec-text-ucl-ed3-only), for example Sydney.
- Article bodies hold 37,266,700 characters in all, against the plan's estimate of about 55 MB
  from the 113 articles in shard 0.
- The extract read about 37 GB from Hugging Face at about 57 MB/s through the container proxy.

## Found on the way

- 387 dataset rows that Wikidata names have an empty `main_entity`, so a match by QID alone
  found 12,024 articles. The extract also matches those rows by title
  (dec-text-title-fallback): 385 rows, 385 articles.
- 59 articles are not in the dataset under their QID or their current title
  (`wiki-missing.csv`). I think most were created or renamed after the snapshot (newest edit
  in the selected rows: 2026-05-12), but I have not checked each one.
- 316 articles appear in more than one dataset row. The jobs keep the row with the latest `date_modified`.
- `sqlib query --endpoint https://query.wikidata.org/sparql` gets HTTP 403, because Node's
  fetch sends `User-Agent: node`. sqlib has no option for request headers, so the build runs
  the query with `node --import scripts/user-agent.mjs` (dec-text-user-agent).
- sqlib joins an absolute `sqlFile` or `templateFile` path to the job file's directory
  (`/tmp/a/tmp/a/x.sql`), so job files use relative paths.
- A PUT over an existing blob in `raw` gets HTTP 403, not 409, because the raw SAS has no write
  permission. `blob.sh` then compares the stored `x-ms-meta-sha256` with the local file.

## Heritage places and disaster events (release ed4-places-1)

`places.sh` builds packages P6 (2,429 Victorian Heritage Register places) and P5 (673 AIDR
disaster events) with the same machinery: sources recorded in `data/sources.json`, one sqlib etl
job per transform, enriched reports, a prov sidecar, and the upload to `raw` and `derived`.
`just pattern::places` runs it in the tool image, because its jobs need DuckDB spatial; the data
goes to `~/places-data` (`PLACES_DATA`). It reads `mb.parquet` and `ste.parquet` from release
ed4-pattern-1.

| Step | What it does |
| --- | --- |
| `sources` | `aidr.csv` from data.gov.au; `scripts/vhd.py` reads all 105 list pages of the Victorian Heritage Database API and the detail of each VHR place |
| `setup` | Installs the DuckDB extensions |
| `jobs` | `vhr-places`, `vhr-terms`, `aidr-events`, `aidr-impacts` |
| `prov`, `rdf`, `verify` | As for ed4-text-1; `verify-places.sh` writes `checks.json` and `unlinked.csv` |
| `upload` | Sources (not the ed4-pattern-1 files) to `raw`, job files and the release to `derived` |

Each place or event links by `dcterms:spatial` to the Mesh Block whose polygon holds its point
(`ST_Contains` over `mb.parquet`), or, when none does, to the nearest state, with `plc:linkedBy`
saying which. On 2026-11-25: 2,413 places and 446 events fell in a Mesh Block; 16 places and 227
events (162 of them shipwrecks) linked to the nearest state. The jobs took about 3 s; the VHD
download about 10 min. The vocabulary is `vocab/places.ttl`.

The upload on monstera used one-day user-delegation SAS tokens from
`az storage container generate-sas --as-user --auth-mode login`: `rcl` on `raw`, so an existing
blob cannot be replaced, and `rcwl` on `derived`.

## Not checked

- No SPARQL store has loaded `asgs-text.nq.gz`; the checks run on the N-Triples in sqlib's
  in-process store. P3 loads it into Fuseki.
- The P10112 codes are taken as Wikidata has them. A code that names the wrong region gives
  a wrong link; the check finds only codes that are missing from the correspondence (none).
- The ANZSCO, ANZSIC, DRFA, AIDR and heritage sources (P4 to P9) are not part of this release.
