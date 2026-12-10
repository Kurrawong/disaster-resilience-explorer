# Disaster planning: use cases and work packages

Plan of 2026-12-07 for pm project `spatial-kg-pattern`, requirement
`brief-study-area-for-disaster-planning`. Working copy:
https://claude.ai/artifact/Fsd9dZXspUH2ieMriqWjhN. Nothing here is built yet.

The plan turns the Area Brief into a tool that answers one question: in this area, who and what needs help first. The user draws or picks a study area, and a workbook of saved sqlib queries and SRL rules reports people, older people, people who need assistance, warning languages, facilities and past events, each with provenance. Polygon aggregation over about 1,000 SA1s is feasible with Mesh Block weights and data already in the KG. I estimate 1 to 3 s per area but have not measured it. Start with WP2 and WP3, which need no new data (see "Sequence").

## Use cases

The user starts from one area, such as a cyclone warning zone, a flood extent or a council. They ask what is in it and who needs help first. A national survey is rare. The users I assume are a council or district disaster management group planner, a state emergency operations analyst, and a recovery agency officer (Red Cross, a state recovery authority). I have not interviewed any of them. The questions come from published guidance cited in the G-NAF plan (`gnaf-plan/gnaf-asgs-plan.html` in the project files).

| # | Use case | The user's question | Data in the KG now | Missing |
| --- | --- | --- | --- | --- |
| U1 | Exposure brief before landfall | How many people and dwellings are in this zone, and how many are old or need help? | Census G01 persons, G04 age, G18 need for assistance at SA1; Mesh Block persons and dwellings | Polygon aggregation (WP3); hazard polygons (WP6) |
| U2 | Warning languages | Which languages must the warning be translated into here? | G13 language at home at SA1, 39 language totals only | The G13 cells for "speaks English not well or not at all" per language (WP2) |
| U3 | Facilities that need early evacuation | Which aged care homes, hospitals and schools are in the zone, and how many beds or students? | None of these facilities | Aged care service list, schools, hospitals (WP5) |
| U4 | Door-knock and alert sizing | How many addresses are in the zone, by street? | G-NAF ACT slice only | Load the national G-NAF build (built 2026-12-03, not in the store); polygon filter (WP3) |
| U5 | History of the place | What happened here before, and which councils had recovery funding? | AIDR events to 2014 (673); heritage places (VIC, QLD) | DRFA activations by LGA (WP5) |
| U6 | Recovery eligibility | Is this address in an activated area for this event? | Address to Mesh Block to LGA (ACT only) | DRFA activations, full G-NAF |
| U7 | Community profile for a local plan | What does the council's profile say about age, language, assistance and disadvantage? | Census, SEIFA, MORT at LGA | Council statistics panel (listed under "Not built" in `pattern/stacks/stats-viewer.md`) |

U1 and U7 need no new data. They need the study-area workflow and polygon aggregation. U2 needs one more set of G13 cells: job `gcp-language` keeps only the 39 language totals (`pattern/stats/vocab/gcp-cells.csv`), so the KG cannot yet say who speaks English poorly. U3 to U6 need new datasets. I recommend a demo story built on U1, U2 and U3, because they show the most data joined in one view.

## Study-area workbook

A study area is one polygon with a name. A workbook is an ordered list of analysis steps that run against it. Each step is a saved sqlib query or SRL rule set, so each result has a query version and a PROV record. The Area Brief map stays as it is. The workbook is a panel beside it.

1. **Define the area.** Draw a polygon, draw a proposed cyclone path as a line with a buffer width, pick a named region (SA2, suburb, council), take an address plus a radius, or load a hazard polygon (WP6).
2. **Resolve the area to units.** Find the Mesh Blocks and SA1s that touch the polygon, with a weight for each (see the next section).
3. **Run the steps.** Each step passes the `(?sa1 ?weight)` rows as a VALUES argument to a stored query. sqlib already takes multi-variable VALUES arguments, so no sqlib change is needed.
4. **Derive.** SRL rules add flags and groups to the results, for example "priority SA1" and clusters of adjacent priority SA1s.
5. **Export the brief.** One printable page, plus a TriG file with the area, the results and a `prov:Activity` per step.

First steps for the workbook:

| Step | Kind | Source in the KG | Output |
| --- | --- | --- | --- |
| Persons and dwellings | count, apportioned | G01; Mesh Block counts | total, with a low and high bound |
| Older people | count, apportioned | G04 | persons 65+, 75+, 85+ |
| Need for assistance | count, apportioned | G18 | persons, by age group |
| Warning languages | count, apportioned | G13 | top languages among people who speak English not well or not at all (needs the G13 cells in WP2) |
| Disadvantage | decile, not apportioned | SEIFA IRSD | persons by decile |
| Facilities in the area | list | WP5 | aged care homes, schools, hospitals |
| History | list | AIDR events, DRFA (WP5) | past events and activations |
| Priority SA1s | SRL rule | the step results | flagged SA1s and their clusters |

The results are deterministic. A result depends only on the polygon, the release ids and the query versions, and the PROV record holds all three. Study areas and their results live in a graph in the browser: sqlib stored queries write to an Oxigraph store in the page. The same stored queries can write to a server backend later by a change of backend. Fuseki keeps the indexed data, which does not change. The brief exports that browser graph as TriG.

SRL is needed for one rule that SPARQL handles badly: grouping adjacent priority SA1s into clusters. That rule is recursive over an SA1 adjacency relation, which the KG does not have yet. A build job can write it from the SA1 polygons in `sa1.parquet`.

## Polygon aggregation and apportionment

Aggregation inside a drawn polygon is feasible with the data we have, and I recommend Mesh Blocks as the apportionment unit. Census detail is published at SA1, but Mesh Block persons and dwellings are in the KG (job `mb-counts`), and every Mesh Block has a full-resolution polygon in `mb.parquet`. Only the Mesh Blocks on the polygon edge need a geometry clip. I have not measured the clip.

**Size of the job at 1,000 SA1s.** Australia has 63,485 Ed4 SA1s and 374,917 Mesh Blocks, so 1,000 SA1s hold about 5,900 Mesh Blocks and about 400,000 people (25.4 million persons / 63,485). Lucene returned the 54,000 Mesh Block fids of the Sydney box in 336 ms (`pattern/kg/README.md`). The stored query `item-values` returned values for 8,785 SA1s in 2.7 s warm (`pattern/stacks/stats-viewer.md`). From these I expect a 1,000-SA1 polygon to resolve and sum in 1 to 3 s.

**Method.**

1. Get candidate Mesh Blocks from Lucene with the polygon's bounding box. The KG takes a box only (gap 3 in `pattern/stacks/README.md`), so the exact test is the next step.
2. Classify each candidate as inside, edge or outside with the exact polygon. Clip only the edge Mesh Blocks.
3. Give each Mesh Block a weight: 1 inside, 0 outside, and for an edge Mesh Block the share of its addresses inside (where G-NAF is loaded), else the share of its area inside.
4. Sum Mesh Block persons × weight per SA1, and divide by the SA1's persons. This gives the SA1's share inside the polygon.
5. Map the Ed4 Mesh Blocks to Ed3 SA1s through the Mesh Block correspondence (`cg-mb`). Pass `(?sa1 ?share)` rows to the stored queries, which return sum(value × share) per item.
6. Report a low bound (inside Mesh Blocks only) and a high bound (every touched Mesh Block) beside the estimate.

**Limits.**

- The method assumes that each Census count spreads over an SA1 in proportion to its persons. This is the usual dasymetric assumption. It is wrong for a count that sits in one place, such as an aged care home, so facilities come from their own points (WP5).
- Rates, scores and deciles are not apportioned. The step reports persons by decile.
- Mesh Block counts are perturbed by the ABS. A sum over many Mesh Blocks is good; one Mesh Block alone is not.

**Where it runs.** Steps 1 to 3 can run in the browser, which already holds the Mesh Block polygons from SOP at street zoom, or in a sqlib DuckDB job over `mb.parquet`. I recommend the sqlib job for the demo, because it gives a run report and a PROV record. The browser path is faster to draw while the user edits the polygon.

### DGGS grid as an option

The release already has rHEALPix cells: each region carries `pat:cell` (resolution 10) and `pat:cell5` to `pat:cell8`, and `cover-r6.parquet` holds area fractions per resolution-6 cell. Resolution-6 cells are about 160 km² each, which is too coarse for apportionment. A precomputed grid would need resolution 9 (about 0.22 km²) or 10 (about 0.024 km², a side of about 156 m). I computed these areas from the rHEALPix layout (6 × 9^r cells over 510 million km²).

|  | Mesh Block method | Precomputed persons grid at resolution 10 |
| --- | --- | --- |
| Build work | none; uses `mb.parquet`, `mb-counts`, `cg-mb` | a new job: persons and SA1 share per cell, from Mesh Block persons × cover fraction |
| Query work | a clip of the edge Mesh Blocks | polygon to cell list, then a sum with no clip |
| Error at the edge | one Mesh Block deep, bounded by step 6 | half a cell, about 80 m |
| Joins hazard rasters (flood depth, fire danger) | no, needs a zonal step | yes, a raster resamples onto the same cells |
| Size | none | about 1 to 2 million populated cells; I have not counted them |
| Unknown | edge clip time | a polygon-to-cell function in the browser or sqlib; `rhealpixdggs` is Python only, as far as I know |

Mesh Blocks first (decision `dr-apportion-by-mesh-block`). Build the grid (WP8) when a hazard raster comes in, because the grid then pays for itself.

## Address lookup and search

Search should start a study area, because the use cases start from a place. Today the Area Brief has one box: names by word prefix, one whole code for digits, and G-NAF addresses for the ACT slice (`addresses-query` over the `addresses` Lucene index, with alias labels). A drawn radius or polygon filters by its bounding box only.

| # | Change | Why | Needs |
| --- | --- | --- | --- |
| S1 | "Use as study area" on an address, suburb, council or region: its polygon, or a radius of 1, 5 or 20 km round a point | The user's first act is to pick a place | WP1 |
| S2 | Load the national G-NAF build into the store | Search outside the ACT. The build has 15,133,268 principals and 92.3 million quads; I expect 22 to 27 GB in TDB2 (`pattern/gnaf/README.md`) | Disk on monstera; about 15 to 20 min of xloader by scaling earlier loads |
| S3 | Street-type and unit forms: "St" and "Street", "U 3/12" and "3/12" | Users type short forms; G-NAF labels use long forms | An analyser or synonym list in the `addresses` index |
| S4 | Typo tolerance on the last word with a Lucene fuzzy term, after exact and prefix hits | A misspelt suburb gives no result today | Query change only |
| S5 | A type label on each suggestion (Address, Suburb, Council, SA2, Facility, Event) and grouped results | The user sees what a hit is before opening it | The search-by-type design from the earlier thread |
| S6 | Click the map to get the address, Mesh Block, SA1, suburb and council at that point | Field reports come as a point | A point query on Mesh Blocks, then the existing feature panel |
| S7 | Search facilities and events by name ("Cyclone Yasi", an aged care home) | Planners name the event or the site | WP5 data |
| S8 | Exact polygon filter in the KG | The bounding box overcounts a long, thin hazard area | Check whether the Lucene fork takes a polygon in `s_intersects` (not checked) |

S1, S4 and S6 are small and give the most to the demo. S2 is the largest cost and matters only if the demo leaves the ACT and Queensland.

## Datasets not yet integrated

The KG holds ASGS Ed3 and Ed4 to Mesh Block, SAL and LGA, the Census tables G01, G04, G08, G13 (totals), G18, G54 and G60, CABEE, SEIFA, ERP, building approvals, AIHW MORT, the Victorian and Queensland heritage registers, AIDR events to 2014, Wikipedia text, and the ACT G-NAF slice. The table lists what was planned or is new for the disaster use cases, with its state.

| Dataset | Use case | State | Source of the plan |
| --- | --- | --- | --- |
| G-NAF, all states | U4, U6, S2 | Built 2026-12-03, 15.1 million principals; not loaded into TDB2 | `pattern/gnaf/README.md` |
| NEMA DRFA activation history by LGA and SAL | U5, U6 | Not loaded. 2,475 rows, 442 of 443 LGA codes match Ed4. Its precondition, LGA in the KG, is now met | `text-datasets/asgs-text-datasets.md` |
| Census G13 cells by English proficiency | U2 | Not loaded; G13 is in the KG as language totals only | this plan |
| GEN aged care service list, 30 June 2025 | U3 | New. XLSX per state with latitude and longitude, released 7 October 2025 ([GEN](https://www.gen-agedcaredata.gov.au/resources/access-data/2025/october/aged-care-service-list-30-june-2025)). Licence not checked | this plan |
| ACARA school locations | U3 | New. Has latitude, longitude and Mesh Block; catalogue entries say CC BY, but one NSW mirror says "not specified" ([catalogue](https://catalogue.data.infrastructure.gov.au/dataset/rdh-acara-data-access-program)) | this plan |
| Hospitals | U3 | New; source not checked | this plan |
| BoM tropical cyclone track database (CSV) | U1, WP6 | New. Download exists; I found no licence statement ([BoM](https://www.bom.gov.au/cyclone/tropical-cyclone-knowledge-centre/databases/)) | this plan |
| A flood extent or fire perimeter | U1, WP8 | Not chosen; the demo uses a cyclone track | `gnaf-plan/gnaf-asgs-plan.html` |
| ADRI-2 resilience index at SA2 (2,330 SA2s) | U7 | Named in the G-NAF plan; no bulk download found ([NHRA report](https://www.bnhcrc.com.au/resources/publications/report/state-disaster-resilience-australia-2025)) | `gnaf-plan/gnaf-asgs-plan.html` |
| AIDR Knowledge Hub events after 2014 | U5 | Download route not checked | `text-datasets/asgs-text-datasets.md` |
| Census tables on motor vehicles per dwelling, dwelling structure and long-term health conditions | U1 | Not planned before. Car access matters for self-evacuation. Table numbers not checked | this plan |
| Composite Gazetteer of Australia (289,560 named features) | S5 | Skipped for full text; useful as place names for search | `text-datasets/asgs-text-datasets.md` |
| PHIDU Social Health Atlas, AEDC | U7 | Left out by decision `stats-leave-out-phidu-aedc` (non-commercial licences) | `pattern/stats/README.md` |
| NSW and WA heritage registers | U5 | Left out: no text (NSW), custom licence (WA) | `pattern/stats/README.md` |

## Data volumes per new source

G-NAF (national or a Queensland slice) and extra Census tables add gigabytes. The Gazetteer, the G13 cells and a DGGS grid stored as RDF add about 1 GB each. Every facility, event and hazard source is under 0.1 GB. The estimates use two measured rates from earlier releases: 240 to 290 bytes per quad in TDB2, and about 7 quads per Census observation (23.0 million quads for 3.29 million observations, `pattern/stats/README.md`). Point features are about 12 quads each (my estimate). Row counts marked "about" are from memory or a search result, not from a download.

| Source | Rows | Quads | TDB2 | Note |
| --- | ---: | ---: | ---: | --- |
| G-NAF, national, loaded into TDB2 | 15.1 M principals | 92.3 M | 22 to 27 GB | Measured quads; the TDB2 size is scaled. Only needed for address search outside a slice |
| G-NAF, Queensland slice | about 3 M principals | about 18 M | 4 to 5 GB | Scaled from the national build by address count. Needed for the Queensland demo |
| Census tables for motor vehicles, dwelling structure, health conditions | 0.3 to 1.1 M observations per table | 2 to 8 M per table | 0.5 to 2.3 GB per table | Scaled from `gcp-age` (21 cells, 1.11 M observations) and `gcp-assistance` (12 cells, 0.31 M). Keep only the cells a step uses |
| G13 "not well or not at all" per language | under 0.56 M observations | under 3.9 M | under 1.1 GB | Upper bound: the G13 totals give 556,436 rows, and these cells are a subset |
| Composite Gazetteer | 289,560 | about 3.5 M | about 1 GB | Only if it is used for place-name search |
| DGGS persons grid as RDF | about 1 to 2 M cells | 5 to 10 M | 1.2 to 3 GB | Avoid: keep it as Parquet (tens of MB) |
| SA1 adjacency for WP4 | about 190,000 pairs | about 0.4 M | about 0.1 GB | Assumes about 6 neighbours per SA1 |
| ADRI-2 at SA2 | 2,330 SA2s × tens of variables | under 0.7 M | under 0.2 GB | No bulk download found |
| BoM cyclone tracks, one line per cyclone | about 1,000 cyclones | about 15,000 | under 0.01 GB | Keep the 6-hourly fixes in Parquet, not RDF |
| GEN aged care services | a few thousand | under 0.1 M | under 0.03 GB | |
| ACARA schools | about 9,600 | about 0.1 M | about 0.03 GB | |
| Hospitals | about 1,300 | under 0.02 M | under 0.01 GB | |
| DRFA activations | 2,475 | about 0.03 M | under 0.01 GB | |
| AIDR events after 2014 | hundreds | under 0.01 M | under 0.01 GB | |
| A study area in the browser | 1,000 SA1 shares and step results | about 10,000 | a few MB of browser memory | Oxigraph held 611,745 quads in a 148 MB JS heap (`docs/viewer-options.md`) |

The store now holds 67.3 million quads in 15.4 GB. The national G-NAF would more than double it. A Queensland slice adds about a third. The Census tables add about 1 GB each, so pick their cells with the same care.

## Work packages

Eight packages. WP1 to WP3 give a working demo of U1 with data we already hold. Sizes are my estimates: S is under a day of agent work, M is one to three days. The section after the table gives the order.

| WP | pm package | Work | Size | After | Met when |
| --- | --- | --- | --- | --- | --- |
| WP1 | `dr-study-area-panel` | Study-area panel: define an area (draw a polygon or a proposed cyclone path, named region, address plus radius), keep it in a browser Oxigraph graph, list the workbook steps, export the brief and TriG with PROV | M | WP2, WP3 | David draws a polygon, runs the steps and downloads a one-page brief whose numbers each link to a query version |
| WP2 | `dr-vulnerability-queries` | Vulnerability queries: stored queries that take `(?sa1 ?share)` rows and return persons, age 65+/75+/85+, need for assistance, SEIFA by decile; add the G13 English-proficiency cells | S | none | For a whole SA2 with shares of 1, each total equals the SA2's published value |
| WP3 | `dr-polygon-mesh-block-weights` | Polygon to Mesh Block weights: a sqlib job that classifies and clips Mesh Blocks, writes SA1 shares and low and high bounds | M | none | On three test polygons the persons estimate lies between its bounds, and a polygon equal to an SA2 gives that SA2's persons |
| WP4 | `dr-srl-priority-clusters` | SRL rules: priority SA1 flags and clusters of adjacent priority SA1s, with an SA1 adjacency job | M | WP2, WP3 | The rules run through sqlib and give the same clusters on two runs |
| WP5 | `dr-facilities-history-data` | Facilities and history data: aged care services, schools, DRFA activations; each point to its Mesh Block (decision `dec-places-point-in-mb`) | M | licence checks | Each dataset has a PROV activity, and every row links to a Mesh Block, LGA or SAL or is listed as unlinked |
| WP6 | `dr-demo-hazard-area` | A past Queensland cyclone for the demo: its BoM track buffered by 100 km, loaded as a study area, plus the Queensland G-NAF slice | S | WP1, WP5 | The demo opens on that area with the workbook run |
| WP7 | `dr-search-to-study-area` | Search for the use cases: S1, S4, S6 now; S2, S3, S5, S7 later | S, then M | WP1 | An address search leads to a study area in two clicks |
| WP8 | `dr-dggs-persons-grid` | DGGS persons grid at rHEALPix resolution 10, compared with WP3 | M | WP3; a hazard raster | On the WP3 test polygons the grid estimate is within the WP3 bounds |

### Sequence

The order follows the dependencies in the "After" column. Packages in the same stage can run at the same time.

1. **Stage 1, data and method.** WP2 and WP3. Both work on data in the KG today and have checks that need no UI.
2. **Stage 2, the panel.** WP1, using the WP2 queries and the WP3 weights. WP7's first part (S1, S4, S6) follows WP1 in the same stage.
3. **Stage 3, new data.** WP5, after its licence checks. It can start in stage 1 if the licence checks are done early, because it depends on nothing else.
4. **Stage 4, the demo.** WP6 (needs WP1 and WP5), then WP4 (needs WP2 and WP3; the clusters show best on the demo area).
5. **Later.** WP8 when a hazard raster is chosen. The national G-NAF load (S2) only if the demo leaves the ACT and Queensland.

The demo story: a past cyclone on the Queensland coast, or a path the user draws for a forecast. The brief gives persons, older people, people who need assistance and warning languages. The map lists aged care homes, past events and the priority SA1 clusters.

## Decisions and open questions

Recorded in pm on 2026-12-07, David's choices:

- `dr-demo-queensland-cyclone`: the demo uses a past cyclone on the Queensland coast, and the panel takes a user-drawn proposed path.
- `dr-apportion-by-mesh-block`: Mesh Blocks first; the DGGS grid later.
- `dr-study-graph-in-browser`: study areas live in a browser Oxigraph graph written by sqlib stored queries, switchable to a server backend; Fuseki keeps the indexed data.

David runs all eight packages in a separate session, in the sequence above.

Open:

- Which extra Census tables, and which of their cells, to load? Each adds about 1 GB (see "Data volumes per new source").
