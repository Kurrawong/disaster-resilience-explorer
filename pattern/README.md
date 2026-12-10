# Spatial KG pattern: first build

This directory holds the first build of the spatial knowledge graph pattern, with ASGS
Edition 4 as the first source. The design, requirements, constraints and success criteria
are on the design page: https://claude.ai/artifact/QRYvQUH61heqMsM19rJ64r (draft 5).
The pm project is `spatial-kg-pattern`.

| Directory | Package | What |
| --- | --- | --- |
| `build/` | `asgs-pattern-build` | ASGS to Mesh Block: RDF with fid, ancestors and rHEALPix cells; SOP, GeoParquet and cell overview files |
| `kg/` | `kg-index-and-queries` | Fuseki config for the Kurrawong image, sqlib stored queries, query timings |
| `web/` | `esri-sop-client` | ArcGIS Maps SDK page over SOP and sqlib, with browser timings |

pm3 was not reachable on 2026-11-23. The records wait in `../pm/pending.jsonl`; replay them
with how-we-work `guides/replay-pending-pm3-records.md`.
