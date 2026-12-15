# Area Brief: statistics viewer

Design, 2026-11-27. pm project `spatial-kg-pattern`; the decisions are recorded there with the slugs
in "Decisions recorded in pm". Mock: `disaster-recovery-ui/stats-viewer-mock.html` in the project
files, published as an artifact (link in the project thread). The mock's values are made up. The
region shapes are generated, and the Australian occupation shares are from memory of the Census 2021
QuickStats; I have not checked them against the store.

The design builds on the search-by-type design (`pattern/stacks/search-by-type.md` on branch
`claude/project-thread-h0xb6l`) and on pm task `brief-show-statistics-and-name-types`.

## Need

Release `ed4-stats-1` holds 3.29M observations: 548k from ABS and AIHW sources at SA2, SA3 and LGA,
and 2.74M Census 2021 cells at SA1 (decision `stats-census-sa1`). The Area Brief shows none of them.
A user needs to answer these questions:

1. What is this area like? (a profile of one region against its parents)
2. Where is X high or low? (a map of one item over many regions)
3. How is X spread over the regions in view? (a distribution, and the outliers)
4. Which areas match a condition? (a numeric filter, such as "Managers share over 20%")

The data has properties that a generic choropleth gets wrong. The section "This data" lists them,
and each later section says how the design handles them.

## Region sizes: the figures to design for

The thread assumed about 400 people per Mesh Block. The figure of about 400 is for an SA1.

| Unit | Count (Ed3, 2021) | Design rule | People |
| --- | ---: | --- | --- |
| Mesh Block | 368,286 | "where possible 30 to 60 dwellings"; many have no dwellings (parks, industry, water) | 69 on average over all MBs (25.42M / 368,286); a residential MB at 2.5 persons per dwelling holds about 75 to 150 |
| SA1 | 61,845 | generally 200 to 800 people | about 410 on average |
| SA2 | 2,473 | generally 3,000 to 25,000 people | about 10,000 on average |

- The Census publishes two values per Mesh Block: usual resident persons and total dwellings
  ("Census Mesh Block Counts", released 28 June 2022). Occupation, industry, language and ancestry
  start at SA1 in the DataPacks. The ABS says not to analyse one Mesh Block alone.
- The release does not load the Mesh Block counts.
- Sources: ABS ASGS Ed3 Mesh Blocks and SA1 pages
  (https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3/jul2021-jun2026/main-structure-and-greater-capital-city-statistical-areas/mesh-blocks),
  Census Mesh Block counts (https://www.abs.gov.au/census/guide-census-data/mesh-block-counts/2021).
  The SA1 and SA2 design ranges and the SA2 count are from the ABS SA1 and SA2 pages as I remember
  them; I did not reopen them for this design.

So a Mesh Block can be a display unit and never a data unit for these tables. Section "Dots at Mesh
Block" uses it for display.

## This data

| Property | Where it holds | Effect on a view |
| --- | --- | --- |
| Measures of different kinds | counts (Census, CABEE, deaths, dwellings approved), rates (crude and age-standardised death rates, density), scores and deciles (SEIFA), ranks (MORT) | A count can be summed and apportioned. A rate, score, decile or rank cannot. The viewer needs the kind of each measure. |
| No denominators | the G08, G13, G54 and G60 cells kept are the items only (`vocab/gcp-cells.csv`); no table total, no G01 persons | A share needs a denominator. The sum of the loaded items leaves out "not stated" and "inadequately described", so it overstates every share. |
| Ed3 source regions | every source (decision `stats-observations-on-source-geography`) | An Ed4 value is an estimate: the sum of value × `asgs:ratioFromTo`. It is exact only where the ratio is 1. |
| Crosswalk quality | `individualQuality`, `overallQuality` (Good, Acceptable, Poor) per correspondence row | The ABS rates how well data converts into each target region. The rating does not know the item: a ratio from total population is wrong for an item that is not spread like the population. |
| Perturbation | every Census cell, totals too | Each cell is a small random amount from the true count. Small cells are unreliable, and a sum of many cells does not equal the published total. The ABS does not publish the exact method. |
| Several levels published | Census at SA1, SA2 and LGA | The published SA2 value and the sum of its SA1s differ. The viewer uses the value published at the level shown. |
| Zeros not written | all sources | A missing observation is 0 for a source that covers every region (Census), and "no data" for one that leaves regions out (SEIFA leaves out low-population SA2s; MORT leaves out small counts). |
| Mixed levels | Census SA1, SA2, LGA; CABEE, ERP, building SA2; MORT SA3, LGA; SEIFA SA2, LGA | One item cannot be drawn finer than its source. |
| Facets count places | `stat:occursIn`, Lucene facets | "Managers: 1,812" in a facet is 1,812 SA1s with at least one manager. It is not persons. A facet down to SA1 on a common item costs about 360 ms (Managers), so it is bounded by the map view. |
| Registered location | CABEE | A business counts where its ABN is registered. A large employer counts once, at its head office. |

## Expected views

These are the views a user of ABS data expects. The design keeps all five.

1. **Facets.** The Results facet of the search-by-type design gets a third group, Statistics. Its
   rows are datasets, and under each, the classification items that match the text. The count is
   regions in view where the item occurs, labelled with the level ("1,812 SA1s").
2. **Region profile.** The region panel gets a Statistics section: one block per dataset, items as
   horizontal bars, with the parent SA2 (or SA3, state) and Australia as ticks on each bar.
3. **Choropleth.** One item, one measure, drawn on the regions in view at the item's finest level.
4. **Histogram.** The distribution of the mapped measure over the regions in view. It is also the
   legend: its bins carry the map classes.
5. **Ranked list.** The top and bottom regions in view for the mapped measure, under the histogram.

## Design for this data

### Measure kinds

Add `stat:kind` to each `stat:Measure` in `vocab/stats.ttl`: `count`, `rate`, `score`, `decile`,
`rank`. The viewer reads it and applies these rules:

| Kind | Map as | Apportion to Ed4 | Sum to a parent | Default class breaks |
| --- | --- | --- | --- | --- |
| count | share, per km², dots, or count (user choice) | value × ratio | yes, from the finest published level | quantiles of the share |
| rate | the rate | no: the source region's value | no | quantiles |
| score | the score | no | no | the publisher's deciles |
| decile | the decile | no | no | 1 to 10, diverging at 5.5 |
| rank | not mapped; listed in the profile only | no | no | none |

### Ways to show a count

A count on its own makes a large or populous region dark. The control above the map has four values
for a count item. The mock shows each one.

| Mode | Value per region | Use | Needs |
| --- | --- | --- | --- |
| Share | item / table total | "Where are managers a large part of the workforce?" | table totals (choice A) |
| Per km² | item / area of the populated Mesh Blocks in the region | "Where are managers concentrated on the ground?" | Mesh Block counts (choice A); with total area only, large rural SA1s read as empty |
| Dots | one dot per N persons, placed in populated Mesh Blocks of the region | "Where do they live?" as a picture; counts stay readable at every zoom | Mesh Block counts (choice A) |
| vs Australia | share here / share in Australia (location quotient), diverging at 1 | "What is unusual about this area?" for language and ancestry | table totals |

Share is the default for Census items. Per km² is the default for CABEE businesses and dwellings
approved, where "per person" is a different question and ERP is the denominator.

### Dots at Mesh Block

This answers "can I see it at Mesh Block". The value is at SA1. The dots for an SA1 are spread over
its Mesh Blocks in proportion to their usual resident persons, and none go in a Mesh Block with no
residents. A park, a lake or an industrial estate then has no dots. The dot position inside a Mesh
Block is random, so the region panel and the hover show only the SA1 value. At one dot per 5 persons,
a Sydney view of about 5,000 SA1s draws about 400,000 dots; the dot size N changes with zoom so the
count stays near 20,000. I have not measured the draw time.

### Crosswalk uncertainty

The map is drawn on Ed4 regions. Each Ed4 value comes from one or more Ed3 rows.

- A region whose value comes from one Ed3 row with ratio 1 is drawn plain.
- A region that is an estimate gets a hatch over its fill: fine hatch for Acceptable, dense hatch
  for Poor, by `individualQuality`. Good is drawn plain. The legend has the two hatch swatches.
- The region panel shows an estimated value with "≈" and a pill with the quality. Its tooltip names
  the Ed3 regions and ratios ("2 SA1 2021: 0.62, 0.38").
- A rate, score or decile is never blended. The Ed4 region shows the value of the Ed3 region that
  `asgs:mapsTo` names (ratio 0.5 or more), with the same hatch rules. A region with no `mapsTo` shows
  "no data".

### Small counts and perturbation

- At each level the viewer uses the value published at that level (SA1, SA2, LGA tables). It sums
  only for levels not published (SA3, SA4, state from SA2), so perturbation errors do not add up over
  thousands of SA1s.
- A share is drawn only when its denominator is 30 or more. A region below that is drawn in the
  "too few" swatch, and the panel shows the count without a share.
- A count from 1 to 4 shows as the number in a muted colour, with the tooltip "Small Census counts
  are randomly adjusted". This is the one explanation on screen, and it is a tooltip.
- I recommend no smoothing in the first version. Choice D lists it.

### Zero and no data

`dcterms:temporal` alone does not say which regions a dataset covers. Add to each `qb:DataSet` the
levels it is published at (`stat:level`) and whether it covers every region of a level
(`stat:complete true` for the Census, CABEE, ERP and building approvals). The viewer draws a missing
value as 0 for a complete dataset and as "no data" (the land colour, no fill) for the others.

### Mixed levels

An item is drawn at the finest level its dataset publishes that is no finer than the zoom allows. At
Sydney-wide zoom the Census draws at SA2; zoomed in, at SA1. MORT stops at SA3 and LGA. The level
pill above the map shows the level drawn ("SA1"); a level the item does not have is disabled.

### Facet counts and cost

The Statistics facet counts places, so its rows read "Managers  1,812 SA1s". The persons total for
the view is in the histogram header ("Managers, 41,230 persons in 1,812 SA1s"). The facet runs at the
level drawn, inside the map view: at Australia zoom it counts SA2s, so the cost of an SA1 facet over
all of Australia does not arise.

### Histogram as legend and filter

- The histogram has one bar per bin over the regions in view, with the map's class colours. A count
  measure uses a log scale; a share uses a linear one.
- The selected region shows as a marker line with its value.
- Dragging over the histogram selects a range. The map then dims regions outside it, and the range
  shows as a chip above the map ("Managers share 20-35%"). This is the numeric facet of question 4.
- The ranked list under it shows the top 5 and bottom 5 regions in view, each selectable.

### Region profile

For the selected region, each dataset is one block. Items are bars sorted by share. Each bar has a
tick for the parent SA2 and for Australia. A "vs Australia" sort lists items by location quotient,
with at least 10 persons, so "Punjabi 4.1×" ranks above "English". The block heading names the source
and period ("Census 2021, occupation") and the "≈" pill when the region is an estimate.

## How the page gets values

`region-statistics` serves the profile: one region, 15-23 ms. The map needs one item over thousands
of regions. Choice C is how.

## Choices for the owner

Each choice has a default. I work to the default unless the owner picks another.

- **A. Denominators.** Default A1.
  - A1: load the table totals (the `Tot` cells of G08, G13, G54, G60), G01 persons at SA1, SA2 and
    LGA, and the Census Mesh Block counts (persons and dwellings per Ed3 MB, crosswalked to Ed4 MB).
    About 0.4M more observations (my estimate: 368k MB rows × 2 plus 64k SA1 rows × 5). Gives share,
    per km² of populated area and dots.
  - A2: use the sum of the loaded items as the denominator. No ETL. Shares are too high by the "not
    stated" fraction, which varies by region; no dots and no populated area.
- **B. Geometry for Census items.** Default B1.
  - B1: draw Ed4 regions, estimated values hatched by quality. One geometry for everything.
  - B2: also load Ed3 SA1 and SA2 geometry and draw Census items on it, exact. Two geometries on one
    map, and Ed3 regions do not select into the rest of the Brief.
- **C. Values for the map.** Default C2.
  - C1: a stored query `item-values` (item, measure, level, list of regions) against Fuseki per view.
    Live and simple. Not measured; a view of 5,000 SA1s is 5,000 bound regions.
  - C2: a display file per dataset and level in blob storage, one column per item, rows by Ed4 `fid`,
    with the Ed4 estimate, the quality and the Ed3 row count; the page reads columns with hyparquet
    (decision `dec-pattern-download-hyparquet`). The KG stays on source regions; the file is a display
    product with its estimate marked, as the SOP files are.
  - C3: precompute per view tile. Fastest to draw; one more build step and storage per zoom.
- **D. Smoothing small areas.** Default D1.
  - D1: no smoothing; small denominators drawn as "too few".
  - D2: an option to shrink each SA1 share toward its SA2 share by the SA1's denominator (empirical
    Bayes). Fewer noisy dark SA1s; the value shown is then a model, not the Census.

## Decisions recorded in pm

| Slug | Decision |
| --- | --- |
| `stats-viewer-measure-kind` | Give each measure a kind that sets its display rules |
| `stats-viewer-count-modes` | Show a count as share, per km², dots or vs Australia |
| `stats-viewer-hatch-estimates` | Hatch estimated Ed4 values by crosswalk quality |
| `stats-viewer-published-level` | Use the value published at the level drawn |
| `stats-viewer-histogram-legend` | Use the histogram as the legend and a range filter |
| `stats-viewer-facet-counts-places` | Label statistics facet counts as regions at the level drawn |

## Not covered

- Time series. Only ERP has two periods; a change view can wait for a second Census.
- Comparing two regions side by side.
- Bivariate maps (two items at once).

## Built, 2026-11-27

The viewer is in the Area Brief (`pattern/stacks/web`, files `src/stats.ts`, `src/statsui.ts` and
the statistics parts of `src/main.ts`). Choices built: A1, B1, C1 and C2 switchable (the strip's
"Statistics" select: "Display files" or "item-values query"), D1 by default with D2 as the "Smooth"
box. The browser check is `pattern/stacks/measure/stats-viewer.mjs`; its screenshots are in
`pattern/stacks/measure/stats-viewer/` and its timings in `pattern/stacks/measure/stats-viewer.json`.

### What the page does

| Part | Built |
| --- | --- |
| Results facet | One "Results" section with groups Names (now with Suburbs and Councils), Text and Statistics. Statistics rows are datasets; each opens to its items; with search text, the matching items (documents index, docType `stat:ClassificationItem`). The count reads "4,016 SA1s": regions in view at the level the item draws at where its value is above 0. |
| Suburbs and councils | Name results with no fid. Opening one reads its detail by code (`pattern-feature`) and draws its Mesh Blocks (stored query `region-fids`). |
| Map | One series on the regions of its level: Share, Per km², Dots or vs Australia for a count; Value for a rate, score or decile. Fine hatch for Acceptable and dense hatch for Poor estimates; the "too few" swatch for a table total under 30; no fill for no data. The level pill lists the series' levels and disables, for the KG source, the levels that are sums. |
| Dots | One dot per N persons, N the smallest of 1, 2, 5, 10, … that keeps the dots in view at 20,000 or fewer, spread over the region's SA1s by their share of the dot pool and placed at pool points inside populated Mesh Blocks. |
| Histogram legend | Bins over the regions in view in the map's class colours, log for Per km², Dots and vs Australia. A drag sets a range: regions outside it are faint, and a chip shows it. Top 5 and bottom 5 under it select a region. |
| Region panel | A Statistics section from `region-statistics` for the region and its parent: a block per dataset, item bars by share with a parent tick and an Australia tick, "≈" and a quality pill for estimates, a sort by share or vs Australia (items with at least 10). At SA3, SA4 and state the Census, CABEE, ERP and building blocks come from the display files, which hold the sums. A dataset with two measures, such as dwellings approved and their value, lists each under its own heading. Each block shows up to 12 rows (24 with no table total) and a control for the rest. A tag in the block heading (Graph or File) opens the provenance panel on the block: the source download, the run and the dataset from `provenance-of`, then the stored query with its text as run, its results and the RDF, or the display file. |
| Smoothing (D2) | At SA1 for Share and vs Australia: (x + m·p) / (n + m), p the SA2 share, m by the method of moments over the SA1s in view. Off by default. |

### Measured on monstera, 2026-11-27

Sydney view (151.05, −33.98 to 151.32, −33.80), 4,214 Ed4 SA1s, headless Chromium on SwiftShader
in Docker, the page at port 3071 on this machine.

| Step | Time |
| --- | --- |
| Page load to first complete map | 1.71 s (paint 1.21 s) |
| `item-values`, published tool, warm: 8,785 SA1s / 4,213 SA1s / 1,064 SA1s / 386 SA2s | 2.7 s / 1.8 s / 0.34 s / 0.32 s (8,785 SA1s cold: 9.0 s) |
| Display file column, 61,423 SA1 rows (one item) | 50 to 222 ms per column, read in parallel |
| Facet counts, 8 occupation items at SA1 in view | under 0.9 s with the redraw |
| Choropleth from the display files (click to drawn) | about 1.0 s, of which `features-fids` 76 ms |
| Choropleth from `item-values` | 2.35 to 2.8 s |
| Dot pool for the view | 43 row groups, 346,708 points, 165 ms |
| `region-statistics` | 43 ms |
| `region-fids`, City of Ballarat (1,705 Mesh Blocks) | 350 ms |

### Not built, and why

- Council statistics: the display stacks draw ASGS main-structure boundaries only, so no council
  map is drawn, and the council panel of a name result shows area and Mesh Blocks without a
  Statistics section. The Census, SEIFA and MORT council values are in the KG.
- `item-values` takes a classification item, so a series with no item (ERP, G01 persons) reads
  from the display files in either source setting.
- The Statistics facet counts come from the display files in both source settings; one
  `item-values` call per facet row would take seconds.
- The ArcGIS engine draws no statistics: `setChoropleth` and `setDots` are MapLibre only.
- The display files are not uploaded to blob storage. With "Data from" set to Blob storage the page
  reads them from this server.
- The "Match in" facet and the grouped result blocks of the search-by-type design are not built:
  this build adds the Results section, its Names, Text and Statistics groups, and the suburb and
  council name types.
