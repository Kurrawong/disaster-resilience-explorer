# Spatial KG pattern: plan

The pm project is `spatial-kg-pattern`. pm holds the requirements, decisions and tasks; this file
is the overview, written on 2026-11-25. Everything runs on one machine (monstera: 12 cores,
60 GB RAM) from the release files and the Azure storage account `asgsstackszospa5otibrxw`
(resource group `asgs-stacks-demo`, subscription "Kurrawong Azure Subscription").

## Work

| Work | State | Where |
| --- | --- | --- |
| ASGS Ed4 region release `ed4-pattern-1` (AUS to Mesh Block, cells, SOP) | done | `pattern/build`, `~/pattern-data/release/ed4-pattern-1` |
| SAL and LGA regions, 12,400 Wikipedia articles, release `ed4-text-1` | done | `pattern/text`, blob `derived/ed4-text-1/` |
| Fuseki store with the features and documents indexes, loaded with xloader | done on monstera | `pattern/kg/load.sh` |
| Nine display stacks, measured over an emulated link on monstera | done | `pattern/stacks`, `pattern/stacks/measure/results*.json` |
| One interface: the Area Brief with article search | done 2026-11-25 | `pattern/stacks/web`, `just pattern::demo` |
| Victorian Heritage Register places (2,429) | done 2026-11-25, release `ed4-places-1` | `pattern/text/places.sh`, blob `derived/ed4-places-1/` |
| AIDR disaster events (673) | done 2026-11-25, release `ed4-places-1` | `pattern/text/places.sh`, blob `derived/ed4-places-1/` |
| Stack comparison read straight from blob, all nine stacks | done 2026-11-25 | `pattern/stacks/README.md`, "Read from blob storage" |
| Stack comparison through a CDN | later | see "CDN comparison" |
| QLever against Fuseki on the same store | done 2026-11-26: same feature answers, QLever slow on map boxes | `pattern/bench`, results doc https://claude.ai/artifact/G2UV5Z8xf7tFajrWED1eZR |
| Ed3 to Ed4 crosswalk (MB to GCCSA), ABS and AIHW statistics with their classification text, Queensland Heritage Register, release `ed4-stats-1` | done 2026-11-27: 32.8M quads, 3.29M observations (Census at SA1) | `pattern/stats`, `just pattern::stats` |
| Suburbs and councils as name results, docAll text field | done 2026-11-27: indexed, and listed by the page as Suburbs and Councils | `pattern/kg/config.ttl`, `pattern/stacks/web` |
| Statistics viewer: denominators, display Parquet, map, histogram legend, region profile | done 2026-11-27 | `pattern/stacks/stats-viewer.md` ("Built"), `pattern/stats` |
| Disaster planning: study-area workbook, polygon apportionment, facilities, search (WP1 to WP8) | planned 2026-12-07 | `pattern/disaster-planning.md` |

## One interface

The Area Brief (`pattern/stacks/web`, `just pattern::demo`, port 3070) is the one page. Wikipedia
articles sit beside the ASGS regions in its "In this area" counts; ticking them lists the articles
for the text and area in force, and an article opens in the right panel with its suburb or council,
the SA2s those overlap, its licence and its provenance, and draws those SA2s or Mesh Blocks on the
map. A region's panel lists the articles about it. The ArcGIS region page (port 3060) and the
article search page (port 3080) were removed. Heritage places and AIDR events sit beside the
articles under "Text in this area" in the same way; each opens with its point's Mesh Block drawn.

## Blob contents

| Container | Access | What it holds |
| --- | --- | --- |
| `raw` | private, write once | Downloaded originals at `{source}/{YYYY-MM-DD}/{file}` |
| `derived` | private | Job outputs at `{release}/{job}/{run id}/` and releases at `{release}/release/{run id}/`: `ed4-text-1` and `ed4-places-1` |
| `stacks` | public read | What the page reads: `ed4-pattern-1/data/` (SOP, cell SOP, manifest, prov) and `ed4-pattern-1/stacks/` (`stacks.json`, MVT and MLT tiles, `display/` GeoParquet and FlatGeobuf) |

Since 2026-11-25 `stacks` also holds the MLT tiles and the GeoParquet and FlatGeobuf display
files, so all nine stacks read from it (35 files under `ed4-pattern-1/stacks/`, 1.57 GB).

## CDN comparison

A CDN run needs Front Door deployed in front of `stacks` (`just pattern::stacks::azure-deploy
true`), its base URL from `just pattern::stacks::azure-urls`, and the same `measure-gpu` run with
that URL, run twice so the second run reads from a warm edge cache.

## Order

1. CDN comparison.
