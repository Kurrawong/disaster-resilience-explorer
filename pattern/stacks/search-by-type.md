# Area Brief: search results by type

Design, 2026-11-27. pm project `spatial-kg-pattern`; the decisions are recorded there with the slugs
given below. Mock: https://claude.ai/artifact/FGqonWEu9e2WaeLRCKgNX1
(`disaster-recovery-ui/search-by-type-mock.html` in the project files).

## Need

A search in the Area Brief runs on two indexes. The search box text goes to `features` (region names
and codes) and to `documents` (title, summary and full text of text items). The page shows this in
two places:

- "In map view" lists region levels as checkboxes. An empty set means all levels.
- "Text in map view" lists Wikipedia articles, heritage places and disaster events. A tick replaces
  the region list with that one type.

A user cannot see from one list whether a word matched a region name or the body of an article. Two
checkbox groups with opposite meanings (tick to narrow, tick to switch the list) add to this.

## Design

### One "Results" facet, all types on by default

One facet section replaces "In map view" and "Text in map view". It has two groups of rows:

| Group | Rows | Index |
| --- | --- | --- |
| Names | State, Capital city area, SA4, SA3, SA2, SA1, Suburb, Council | `features`, field `layer` |
| Text | Wikipedia article, Heritage place, Disaster event | `documents`, field `docType` |

- Every row is a checkbox, ticked by default. A tick means "search this type". Untick to remove it.
- The count on each row is the count for the current text and area, sideways: an unticked row still
  shows its count, greyed.
- The group heading is also a checkbox, for all rows in the group.
- Australia shows only when it matches. Mesh Blocks stay out of the results, as now.

### "Match in" for text

A second small facet, under Text: Title, Summary, Full text. All ticked by default. Its ticks set the
`fields` value of the `documents` calls (`docTitle`, `docAbstract`, `docBody`). Counts are sideways,
one `documents-facet` call per field. This answers "did I hit the article body or only titles".

Names have one match field set (name, name prefix, code prefix), so they get no "Match in" control.

### Results grouped by type, ranked within each type

The list under the facets shows one block per ticked type with at least one hit:

1. Block heading: type name and count, and "All 412" on the right.
2. The top 3 hits of that type, in rank order within the type.
3. "All 412" opens that type alone as the full paged list, as the page does today. A back control
   returns to the grouped list.

When only one type is ticked, the grouped list is that type's full paged list.

Block order is fixed: Names (largest level first), then Text (articles, heritage places, events).

### Ranking within a type

- Text: BM25 over title, summary and full text, title boosted ×3 (`docTitle:(q)^3 OR (q)`), as now.
- Names: the current query is a prefix query per word. Lucene gives a prefix query a constant
  score, so a page is in index order (bench `causes.json`, cases `W5/prefix-*`, seen on the
  documents index; the features index uses the same query type). Add a whole-word clause:
  `label:(w1 AND w2)^4 OR (w1* AND w2*)`. Whole-word matches then rank first, by BM25, and
  prefix-only matches follow in index order. A name with the word "Rock" ranks above "Rockhampton".

### Calls

No new stored query. The page calls the existing tools with a type filter:

1. Round 1, in parallel: `features-facet` (layer), `documents-facet` (docType), and one
   `documents-facet` per text field for "Match in".
2. Round 2, in parallel: one `features-query` (`limit=3`, `layer` = that level) per ticked level with
   a non-zero count, and one `documents-query` (`limit=3`, `docType` = that type) per ticked type
   with a non-zero count.

At most 6 + 3 page calls; each page search measured 4 to 6 ms on monstera (dec-index-ids-only).
I have not measured the round-trip total from a browser.

### The cross-field AND fault

The Kurrawong Fuseki fork drops a row from `luc:query` when the AND-ed words sit in different fields,
while `?total` still counts it ("association AND neighbouring": 349 rows, total 366; bench
`causes.json`, cases `W5/and-*`). The grouped list makes the gap visible: a block heading says 366 and "All 366"
pages through 349. "Match in" counts are per field, so they are not affected. The owner chose
option C1 below, a catch-all field.

## Decisions recorded in pm

| Slug | Decision |
| --- | --- |
| `search-types-all-on` | One Results facet over region levels and text types, all ticked by default |
| `search-group-by-type` | Results list one block per type, top 3 each, fixed order |
| `search-match-in-fields` | A "Match in" facet sets the text fields searched |
| `search-names-whole-word-boost` | Rank whole-word name matches above prefix-only matches |
| `search-blocks-from-existing-tools` | Build the blocks from existing tools, one call per type |
| `search-sal-lga-name-results` | Add suburbs and councils to the region-name results (owner choice) |
| `search-doc-all-field` | Match text search on a catch-all `docAll` field (owner choice) |

## Choices for the owner

- B. Suburbs and councils as name results. Owner chose B1 on 2026-11-27
  (`search-sal-lga-name-results`). SAL and LGA regions are in the KG but not in the
  `features` index (`FeatureShape` targets the main structure only), so "Ballarat" as a council name
  finds nothing under Names today. B1: add them as layers `sal` and `lga`, with label, code, state
  and SA overlaps, drawn by their Mesh Blocks; needs a re-index. B2: leave them reachable only
  through articles.
- C. The cross-field AND fault. Owner chose C1 on 2026-11-27 (`search-doc-all-field`). The
  default query is `+docAll:(q) docTitle:(q)^3 docAbstract:(q) docBody:(q)`. With Match in
  narrowed, the required clause is the ticked fields, so the fault can return there; pm task
  `fork-luc-query-cross-field-and` covers the fork fix. C1: add a catch-all `docAll` field (title, summary and body) that the
  query must match, with the per-field clauses as boosts; the documents index grows by about the
  body size (I have not measured it). C2: fix `luc:query` in the fork. C3: show it as is and note
  the gap.
