# Study-area weights

`pattern/study` turns a polygon into the share of each ASGS Edition 3 (2021) SA1's persons that lives
inside it, with a low and a high bound. The stored queries `area-counts`, `area-age-bands` and
`area-seifa-deciles` (`pattern/kg/queries`) take those shares and sum Census counts over the area.
It is package `dr-polygon-mesh-block-weights` of pm project `spatial-kg-pattern`, under decision
`dr-apportion-by-mesh-block`; the use cases are in `pattern/disaster-planning.md`.

## Run

With releases `ed4-pattern-1` and `ed4-stats-1` built, from the repository root:

```sh
just pattern::study-area pattern/study/test/townsville-circle.geojson
```

The input is a GeoJSON file with one or more polygons, read as one area, and a `name` property. The
recipe runs `study.sh` in the tool image and writes `$PATTERN_DATA/study/<file name>/`:

| File | Content |
| --- | --- |
| `area.nt` | The `study:StudyArea` with its name and WKT, and one `study:RegionShare` per Ed3 SA1 (terms in `vocab/study.ttl`) |
| `sa1-shares.parquet` | Per SA1: Mesh Block persons, persons inside, the share and its bounds |
| `mb-weights.parquet` | Per Ed4 Mesh Block near the area: inside, edge or outside, its weight, and whether addresses or area set it |
| `report.json` | The sqlib run report |

`GNAF_SLICE` names the G-NAF release directory whose addresses weight the edge Mesh Blocks. The
default is the ACT and Queensland slice, `~/gnaf-qld/release/ed4-gnaf-1-act-qld`, built with
`GNAF_DATA=~/gnaf-qld GNAF_RELEASE=ed4-gnaf-1-act-qld STATES="ACT QLD" just pattern::gnaf`.

## In the Area Brief

The page gives a drawn area its weights with the stored query `area-weights`
(`pattern/kg/queries/area-weights.rq`), which runs on the KG through sqlib, so the deployed site needs
no service of its own for it. `just pattern::demo` also serves the route `POST /study/weights`, which
runs `study.sh` on a posted GeoJSON area; the page no longer calls it. The page opens the Cyclone Yasi 2011
study when it is loaded with no parameters. The left panel's **New study** tab starts a study area
from one of:

- a drawn box, radius or polygon: **Study** beside the area, then **Run**;
- a region, suburb or council: **Study** in its panel, which takes its polygon from
  `pattern-export-rdf` and runs at once;
- an address, from the search suggestions, the point tool or **What is here** in the map's right-click
  menu: **Study 1 km**, **5 km** or **20 km**.

The page:

1. runs `area-weights` with the shape as WKT and loads the returned N-Triples into a named graph, the
   area's IRI, of an Oxigraph store in the page;
2. runs `area-counts`, `area-age-bands`, `area-health-conditions` and `area-seifa-deciles` through sqlib, with the area's SA1
   shares (`study-area-shares`) as their argument;
3. writes each step as a `prov:Activity` with the query version it ran, and each result row, into the
   area's graph with the stored updates in `queries/`;
4. runs the priority SA1 rules (below);
5. shows the results in three tabs of the study panel: **Situation** (sitreps, below), **Priority
   areas** (below) and **Demographics** (who lives here, languages, long-term health conditions,
   persons by IRSD decile). A study with sitreps opens on Situation, any other on Priority areas;
6. exports a one-page HTML brief, read back from the graph with `study-results`, and the store as TriG.

Each step links to what it ran in the sqlib UI (default `http://127.0.0.1:3036`, `?sqlibUi=<url>` for
another): the query at the version that ran, with the area's arguments filled in and the Fuseki backend
picked, or the rule set. A hazard area's stored weights link to the etl job on GitHub.

A cluster, centre or isolated SA1 picked in the study panel or clicked on the map is selected in its
tab, which shows its details under it: a cluster's SA1s with their persons and measures, a centre's
profile and catchment, an isolated SA1's cut-off Mesh Blocks.

A figure, language row, decile bar or priority cluster puts its lineage in the Provenance bar under
the map, which stays folded until the reader opens it (`src/provenance.ts`, decision `demo-provenance-flow-top-down`). Its left half is a flow from top to
bottom: the source download, the etl run that ingested it, the KG dataset or graph, the study
steps, and the result. Its right half is the record of the box picked. The stored query `provenance-of`
(`pattern/kg/queries`) gives the first three from the prov graph of the releases; the study graph
gives the last two. Each record is wrybill's resource view, vendored in
`src/wrybill/`, of the box's IRI, with its triples from the study store (`study-resource`) and the
KG (`resource-describe`), every IRI named by the label cache, and links to the job file or the
sqlib query. An IRI in the record opens its own record in place.

**Focus** in the left column shades each SA1 of the study area by persons aged 75 and over, persons
needing assistance, or persons speaking English not well, per km² (decision
`demo-focus-map-sa1-density`). The stored query `area-focus` takes the area's SA1 shares and returns
per Ed3 SA1 the Census 2021 count, the count inside the area, and the Ed4 SA1 of the same code, whose
boundary the map shades in five quantile classes. Ed4 shapes stand in for the Ed3 ones, and an Ed3
code with no Ed4 SA1 is left out. SA1 boundaries are drawn from zoom 7, so the map first moves to
where most of the measure's persons live.
The stored texts have no comment lines: `bootstrap.mjs` here and in `pattern/kg` drops them and puts
the leading comment in the sqlib description.

The updates and reads in `queries/` are library `asgs-study` in sqlib. The page fetches it as a
bundle with its updates and runs it with `@sparql-query-lib/runtime` on Oxigraph (decision
`dr-study-graph-in-browser`). Register it after a change:

```sh
SQLIB_URL=http://127.0.0.1:3035 node pattern/study/bootstrap.mjs
```

`pattern/stacks/web/vendor/` holds the two runtime packages, packed from the sqlib checkout with
`pnpm pack`, until they are published to npm.

Measured on monstera, 2026-12-07, with a 15 km radius over Townsville (411 SA1s, 150,973 persons):
the six steps take 3.9 s on a cold page, of which the weights take 0.7 s; a second area takes 1.3 s.

## Priority SA1s

The workbook's last step flags the area's priority SA1s and groups adjacent ones into clusters
(package `dr-srl-priority-clusters`, decisions `dr-priority-sa1-rule` and
`dr-priority-rules-per-study-area`). An Ed3 SA1 is a priority SA1 when its share of persons aged 75
and over, of persons who need assistance with core activities, or of persons who speak English not
well or not at all is above zero and at or above the 90th percentile of that share over its state's
SA1s.

1. `just pattern::priority` runs `priority.sh`, which runs the sqlib etl job
   `jobs/sa1-priority.json`: for every Ed3 SA1 its three shares and state, each state's percentiles,
   and SA1 adjacency, as N-Quads in `$PATTERN_DATA/study/priority/`. `just pattern::index` loads them.
2. The step runs the stored query `area-priority-facts` (`pattern/kg/queries`) on the area's SA1s
   that have people inside it: `queries/study-area-sa1s-inside.rq` keeps those whose persons inside
   the area round to at least 1 (decision `dr-priority-sa1s-with-persons-inside`). An SA1 that only
   touches the area's edge, with all its addresses outside, is left out.
3. sqlib runs the rule set `priority` (`rules/priority.srl`, library `asgs-study`) on those facts,
   pinned to its current version, and the page loads the inferences into the area's graph. A cluster
   is named by its member SA1 with the smallest IRI.
4. `queries/study-priority.rq` reads the SA1s back by cluster, with the persons of each inside the
   area, for the panel and the brief.

Adjacency: two Ed3 SA1s are adjacent when they share an edge, found as two or more shared boundary
vertices of their Mesh Blocks. Ed3 SA1 polygons are not in the release, so each Ed4 Mesh Block
stands for the Ed3 SA1 that most of its persons come from.

Measured on monstera, 2026-12-07: the job takes 9 s and writes 642,520 triples. On the Cyclone Yasi
area (270 SA1s) the rule set flags 66 priority SA1s in 32 clusters in 0.7 s, the same on two runs,
and a connected-components count in Python over the same facts gives the same 32 clusters.

On 2026-12-10 the area's SA1s were limited to those with people inside. Yasi then has 65 priority
SA1s in 31 clusters: the dropped SA1, 31801146304 (Dalrymple, 206 persons, 15% aged 75 and over),
has a share of 0 inside the area. Canberra 2003 went from 10 SA1s in 10 clusters to 4 in 4.

## Sitreps

A sitrep records what was observed about a study area at one time (packages
`dr-sitrep-graph-rules`, `dr-centre-profile` and `dr-isolated-sa1s`; decisions
`dr-sitrep-named-graphs`, `dr-sitrep-derived-facts-and-inferences`, `dr-centre-catchment-nearest`
and `dr-isolation-from-mesh-block-travel-files`). Each sitrep is a named graph in the page's store,
`<area>/sitrep/<UTC time>`, with terms from `vocab/situation.ttl`: the evacuation centres with their
point, capacity and headcount, registered counts, and the travel scenario of the road closures that
apply. The study panel's **Situation** tab shows them, one per time, as "Situation at" the time; the
vocabulary and the stored queries keep the name sitrep. **New situation** writes one with the centres of the sitrep before it and no
headcounts; **Place centre** takes a point from the map.

For the sitrep shown, `src/situation.ts` in `pattern/stacks/web` clears `<sitrep>/inferred` and
writes into it:

1. the catchments: every Ed3 SA1 of the study area goes to the centre nearest the centroid of its Ed4
   SA1 (`area-sa1-centroids`);
2. per centre, `area-counts`, `area-age-bands`, `area-seifa-deciles` and `area-health-conditions` on
   its catchment, each estimate scaled by headcount ÷ catchment persons;
3. with a scenario, the Ed4 Mesh Blocks with no hospital and no road out within 360 minutes in the
   travel files `exit-mb.parquet` and `nearest-mb.parquet`, as one NoRoute fact per Ed3 SA1 with the
   Mesh Blocks' persons (`mesh-block-persons`) and their share of the SA1's persons, then the same area
   queries on those shares;
4. a `prov:Activity` per step, linked to the sqlib UI with its arguments;
5. what rule set `situation` (`rules/situation.srl`) infers: the adopted figure for each measure (a
   registered count, else the estimate), centres over capacity, isolated SA1s and SA1s that need
   resupply.

The TriG export holds the sitrep graphs with the area's. Sitreps are not kept between visits.
`areas/sitreps/yasi-2011.trig` holds two illustrative sitreps for the Cyclone Yasi area, made up for
the demo; the panel marks them Illustrative.

Measured on monstera, 2026-12-10, on the Qld and ACT slice of the KG, Yasi area (270 SA1s):

| Sitrep | Centres | SA1s per catchment | Isolated SA1s | Derive |
| --- | --- | --- | --- | ---: |
| 2 Feb 2011, 08:00 | Innisfail, Tully | 151, 119 | none | 0.9 s |
| 3 Feb 2011, 08:00, Bruce Highway closed | Cardwell, Innisfail, Tully | 66, 151, 53 | 4 | 1.5 s |

Each centre's persons estimate equals its headcount (420 and 310; then 180, 540 and 465). Tully is
over capacity only in the later sitrep, and Innisfail's need for assistance is the registered 61 in
place of the estimate. The closures cut off 7 Mesh Blocks: the 6 that have a route out in the
baseline, in SA1s 30603116109 (198 persons), 30603116121 (190) and 30603116122 (5), and one in SA1
31501139703 (33) that has no route out in the baseline either.

`areas/sitreps/canberra-2003.trig` holds two illustrative sitreps for the Canberra bushfires 2003
burn area, made up for the demo and marked Illustrative the same way. Their centres stand in Weston
Creek, Kambah and Higgins and are not the centres of 2003. Checked on 2026-12-10 on the same slice:

| Sitrep | Centres (headcount / capacity) | SA1s per catchment | Isolated SA1s |
| --- | --- | --- | --- |
| 18 Jan 2003, 10:00 | Higgins 40 / 250, Weston Creek 90 / 350 | 5, 64 | none |
| 18 Jan 2003, 18:00, Cotter Road closed | Higgins 150 / 250, Kambah 160 / 300, Weston Creek 410 / 350 | 5, 20, 44 | none |

Weston Creek is over capacity in the later sitrep, and its need for assistance is the registered 12
in place of the estimate of 8. Neither closure of the Canberra travel files cuts off anyone: the
Tuggeranong Parkway closure cuts off Mesh Blocks in three SA1s, all with 0 persons, and the Cotter
Road closure none.

## Hazard areas

`areas/` holds hazard polygons that a study area starts from, each as `<stem>.geojson` and
`<stem>.nt`. The Area Brief serves them at `./areas/`, and `?study=<stem>` opens the page on that area
and runs the workbook. The page loads the `.nt` file into the area's graph and records the area
`prov:wasDerivedFrom` the hazard (stored update `study-record-source`), so the brief names the source
(decision `dr-hazard-area-file-with-prov`).

`yasi-2011` is Cyclone Yasi's track in the BoM Tropical Cyclone Database (disturbance
`AU201011_14U`, 14 fixes from 31 January to 3 February 2011) buffered by 100 km. The database is CC BY
4.0 with attribution to the Bureau of Meteorology. Make it again, or another cyclone's area, with:

```sh
just pattern::hazard AU201011_14U 100 "Cyclone Yasi 2011, 100 km" yasi-2011
```

The recipe runs `hazard.sh`, which fetches the database once to `$STATS_DATA/sources/bom-tc/` and runs
the sqlib etl job `jobs/cyclone-area.json`. The job joins the fixes in time order, buffers the line in
Australian Albers (EPSG:3577) and simplifies the polygon with a tolerance of 0.005° (about 500 m).

`canberra-2003` is the burn area of the 18 January 2003 Canberra fires: the one "total burn area"
polygon of the ACT Government's [2003_Bushfire_Data](https://www.data.act.gov.au/d/sksx-b49e)
(CC BY 4.0, attribution to the ACT Environment and Sustainable Development Directorate), with no
buffer or simplification (decision `canberra-2003-burn-area-unbuffered`). It covers the ACT side of
the fires only: 1,797 km² in Australian Albers, 72 Ed3 SA1s with persons and about 13,000 Census 2021
persons inside. Make it again with:

```sh
just pattern::fire canberra-2003
```

The recipe runs `fire.sh`, which fetches the polygon once to `$STATS_DATA/sources/act-bushfire-2003/`
and runs the sqlib etl job `jobs/fire-area.json`. The burn area holds suburbs built since 2003, such
as Wright, Coombs and Denman Prospect, so the Census 2021 persons inside it are not the people who
lived there in 2003.

The fires' property damage comes from the same dataset: 987 polygons, each a block with one damage
status (uninhabitable, primary dwelling damage, outbuilding damage, property redevelopment). The same
block is listed with several statuses 337 times, so there are 571 blocks. `just pattern::fire-damage`
runs `fire-damage.sh` and the sqlib etl job `jobs/fire-damage.json`, which link each block to every
G-NAF address of today whose point lies inside it and to the Ed4 Mesh Block holding its point on
surface. It writes `$PATTERN_DATA/study/canberra-2003/damage.nq.gz`, graph
`https://example.org/asgs/hazard/act-bushfire/2003-01-18/damage`, for `just pattern::index`, and the
map file `areas/damage/canberra-2003.geojson`, which `areas/index.json` names as the area's `damage`.
On 2026-12-09 the 444 uninhabitable blocks hold 692 addresses today, and all 571 blocks 859. With the
Canberra study open, **Property damage** under Show on map draws the blocks by their most severe
status and lists today's addresses per status.

A hazard area's weights are stored in the KG, so the page does not run the weights job for it
(decision `dr-hazard-area-weights-stored`):

```sh
just pattern::study-area pattern/study/areas/yasi-2011.geojson
just pattern::study-area pattern/study/areas/canberra-2003.geojson
```

For a GeoJSON whose feature names a `hazard`, `study.sh` also writes
`$PATTERN_DATA/study/<stem>/area.nq.gz` with `store-area.mjs`. The file holds the job's N-Triples, the
area `prov:wasDerivedFrom` the hazard, and the weights step, all in the named graph whose IRI is the
study area. `just pattern::index` loads every such file. The page asks the stored query
`study-area-of-source` for the hazard's area, and runs `area-weights` only when the query returns
nothing.

## Method

`jobs/area-weights.sql` describes each step. In short: an Ed4 Mesh Block with at least 99.9% of its
area in the polygon counts whole, one with at most 0.1% counts nothing, and an edge Mesh Block counts
the share of its addresses inside, else the share of its area. Census 2021 Mesh Block persons are on
Ed3 Mesh Blocks; each is split over Ed4 Mesh Blocks by the ABS correspondence ratio and grouped into
its Ed3 SA1 by the ABS Edition 3 allocation file `MB_2021_AUST.xlsx` (fetched by
`pattern/stats/build.sh`, converted once to Parquet in the stats work directory). The share is persons inside over the SA1's Mesh
Block persons. The low bound counts inside Mesh Blocks only, the high bound every Mesh Block the
polygon touches.

`area-weights` does the same in SPARQL, with two differences, both measured on a polygon over
Braddon and Turner in Canberra on 2026-12-11 against the job:

- Inside and outside use a tolerance of 0.00003° (about 3 m) on the polygon's edge, in place of the
  0.1% area sliver. Both classified the 169 Mesh Blocks the polygon touches the same way.
- An edge Mesh Block with no G-NAF address in the KG weighs 0, where the job takes the share of its
  area inside: Jena's `geof:area` returns no value. Such a Mesh Block holds few or no persons; on the
  test polygon the largest change to an SA1 share was 0.005.

Its Ed3 SA1s come from `skos:broader` on each Ed3 Mesh Block, written by the stats job
`ed3-hierarchy` from the same allocation file. The query takes about 3 s on that polygon on a
national KG.

Limits:

- A count is assumed to spread over an SA1 in proportion to its Mesh Block persons. That is wrong for
  a count held in one place, such as residents of an aged care home.
- Rates, scores and deciles are not apportioned; `area-seifa-deciles` reports persons by decile.
- The ABS perturbs every Mesh Block count. A share over many Mesh Blocks is close; one over a single
  Mesh Block is rough.

## Check

```sh
node pattern/study/check.mjs
```

For each polygon in `test/`, already weighted by `study-area`, the check runs `area-counts` on the
persons dataset through sqlib. It passes when the estimate lies within its bounds and, for the two
polygons that are an SA2's Mesh Blocks, when the estimate equals the G01 sum of that SA2's SA1s within
0.5% and the ABS SA2 cell within 6 × √(SA1s) persons. It writes `measurements/check.json`.

Measured on monstera, 2026-12-07: all five polygons pass. The Brisbane 15 km circle (2,684 SA1s,
1.14 million persons) weights in 0.56 s and sums in 0.65 s; the SA2 polygons give their SA1 sums
exactly, with low and high bounds equal to the estimate.
