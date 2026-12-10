# asgs-rdf

The ABS Australian Statistical Geography Standard (ASGS) Edition 4, July 2026 to
June 2031, main structure (AUS, STE, GCCSA, SA4, SA3, SA2, SA1) as RDF. The
sqlib CLI does the transformation. Each run leaves a PROV-O record that links
to the pm decisions behind the build.

The pm project is `asgs-rdf`; this repository implements package
`wp-asgs-ed4-build`, contract r1. The decisions are in `decisions.json`, copied
from the pm record with their transaction numbers.

## What is here

| Path | What it is |
| --- | --- |
| `jobs/<level>.sql`, `jobs/<level>.json` | one sqlib ETL job per level: DuckDB SQL over the ABS workbook, and its column mapping |
| `jobs/region.rq` | the CONSTRUCT template all level jobs share |
| `jobs/prov.*` | the provenance job: reads the run reports, writes PROV-O |
| `vocab/asgs.ttl` | the small local vocabulary (one class per level) |
| `queries/check-*.rq` | the acceptance checks, run with `sqlib query` |
| `queries/viewer-*.rq` | the SELECTs the viewer is built from |
| `scripts/pipeline.sh` | the whole run, from download to viewer |
| `viewer/template.html` | the viewer page; `scripts/build-viewer.mjs` fills in the data |
| `dist/asgs-ed4.nq.gz` | the output: data, vocabulary and provenance graphs |
| `dist/reports/*.json` | the sqlib run reports, enriched with source hashes and decisions |
| `dist/viewer.html` | the viewer; open it in a browser, no server needed |
| `data/sources.json` | the source URLs, sizes and SHA-256 of the downloaded workbooks |

## Graphs in `asgs-ed4.nq`

| Graph | Content |
| --- | --- |
| `https://example.org/asgs/ed4/graph/data` | 66,578 regions, 599,088 triples |
| `https://example.org/asgs/ed4/graph/vocab` | the vocabulary |
| `https://example.org/asgs/ed4/graph/prov` | one `prov:Activity` per ETL run |

A region:

```turtle
<https://example.org/asgs/ed4/sa2/101021007>
    a geo:Feature, asgs:StatisticalArea2 ;
    rdfs:label "Braidwood" ;
    dcterms:identifier "101021007" ;
    asgs:edition asgs:Edition4 ;
    asgs:changeFlag "0" ;
    asgs:changeLabel "No change" ;
    asgs:areaAlbersSqKm "3418.3524"^^xsd:decimal ;
    geo:sfWithin <https://example.org/asgs/ed4/sa3/10102> .
```

Its run:

```turtle
<https://example.org/asgs/ed4/run/<runId>/sa2> a prov:Activity ;
    prov:used <https://example.org/asgs/ed4/source/SA2_2026_AUST.xlsx> ;   # with asgs:sha256, prov:atLocation the ABS URL
    prov:generated <https://example.org/asgs/ed4/file/sa2.nt> ;            # with asgs:sha256
    prov:wasAssociatedWith <https://github.com/recalcitrantsupplant/sqlib/commit/…> ;
    asgs:plan <urn:pm:asgs-rdf:wp-asgs-ed4-build-r1> ;
    prov:wasInfluencedBy <urn:pm:asgs-rdf:dec-etl-sqlib-xlsx> , … .
```

## Geometry and releases

Package `wp-map-geometry-hybrid`, contract r1, adds the boundaries from the ABS
main structure GeoPackage (GDA2020), AUS to SA2 by default (`GEOMETRY_LEVELS`
adds `sa1`, then `mb`). One release id names every part:

| File in `dist/release/<release>/` | What it is |
| --- | --- |
| `asgs-ed4.pmtiles` | vector tiles z0 to z12, one layer per level, properties `code` and `label` |
| `geometry/<level>.parquet` | GeoParquet, full resolution, code order, row groups of about 8 MB |
| `geometry/<level>.geojsonl` + `.idx` | GeoJSONSeq, one feature per line, and `code,offset,length` per feature |
| `geometry/<level>.nt` + `.idx` | the geometry triples per region, and their byte ranges |
| `client/<level>.json` | code, label, parent and bbox per region: the client copy, no geometry |
| `asgs-ed4.nq.gz` | data, vocabulary and provenance graphs |
| `asgs-ed4-geometry.nq.gz` | the geometry graph: `geo:hasGeometry`, `geo:asWKT` typed `geo:wktLiteral`, GDA2020 |
| `reports/*.json` | the sqlib run reports, the geometry runs included |
| `manifest.json` | release IRI, feature counts, PROV activities, sources, and every file with its SHA-256 |

Line files concatenate: any set of records from `.geojsonl` or `.nt` is a valid
file. The offset index lets a server copy just those byte ranges.

The geometry graph comes from one sqlib job per level (`jobs/geom-<level>.*`),
so each has its own PROV activity. The GeoParquet, line files and tiles come
from `scripts/geometry.py` (DuckDB) and `scripts/tiles.sh` (tippecanoe).
`scripts/check-release.py` checks that the feature count per level is the same
in the parquet, both indexes, the tiles and the geometry graph, that every index
range is one whole record, and that every file matches the manifest.

## Tasks

`just` lists them. The main ones:

- `just release`: the RDF, geometry, tiles and manifest, with all checks.
- `just blob-setup`: create the container and its CORS rule (once).
- `just upload`: put the release under `asgs/ed4/<release>/` with immutable
  cache headers, then write `asgs/ed4/latest.json`.
- `just publish`: both.

Copy `.env.example` to `.env` for the Azure settings. The tasks need Node 22,
Python 3 with `duckdb` and `openpyxl`, `tippecanoe` 2.x, `unzip`, and the az
CLI (or Docker, for its image).

## Run it

1. Build the sqlib CLI: in a sqlib checkout, run `pnpm install && pnpm build`.
2. Run `SQLIB=/path/to/sqlib scripts/pipeline.sh` from this directory. It needs
   Node 22.4 or later, Python 3 with `openpyxl`, and access to abs.gov.au.
3. Set `REFRESH=1` to download the workbooks again.

The pipeline stops when a check fails. The checks are:

- each level's region count equals the row count of its ABS workbook, counted
  with openpyxl apart from DuckDB and sqlib;
- every region except AUS has exactly one `geo:sfWithin` parent, and the parent exists;
- there is one ETL activity per level, each with a source SHA-256, an output
  SHA-256 and at least one pm decision.

## Limits

- The IRI base `https://example.org/asgs/ed4/` is a placeholder (pm question `q-real-base-iri`).
- Mesh Blocks, the Indigenous and non-ABS structures and Edition 3 are out of scope for r1. Boundaries are in `wp-map-geometry-hybrid` r1, AUS to SA2 by default.
- 19 regions per level below STE (such as "Migratory - Offshore - Shipping") have no boundary; they are in the RDF but not in the geometry files.
- The GeoParquet, line files and tiles have no PROV activity of their own yet; `manifest.json` holds their hashes.
- The provenance graph does not describe the provenance job itself; its report is `dist/reports/prov.json`.

Source data: Australian Bureau of Statistics, ASGS Edition 4, CC BY 4.0.
