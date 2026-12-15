# Three Lucene indexes against two

This benchmark times the Area Brief's refresh on two layouts of the KG's Lucene indexes, with the same data, the same Fuseki image and the same limits. pm decision `index-layout-measure-three-plans` in project `spatial-kg-pattern` records the method.

| Layout | Indexes | Config |
| --- | --- | --- |
| A | `features` (regions, suburbs and councils), `documents` (text items, places, events, classification items), `addresses` (G-NAF) | `config-a.ttl`, a copy of `pattern/kg/config.ttl` |
| B | `reference` (regions, suburbs and councils, classification items), `instance` (text items, places, events, addresses) | `config-b.ttl` |
| C | `reference` (as in B), `text` (text items, places, events), `addresses` (G-NAF) | `config-c.ttl` |

Every field and shape is the same in both layouts. Layout B also indexes an address's `rdf:type` as `docType`, so one facet call on `instance` counts every text type and the addresses.

## Plans

A refresh is what `refresh()` and `refreshHits()` in `pattern/stacks/web/src/main.ts` send after a search or a pan: feature facets, the first page of regions, the text type counts (after the SA2s in view are found), the article page and its State counts when the article list is open, classification items that match the words, the address count, and the map's hits.

| Plan | Layout | Calls |
| --- | --- | --- |
| `a-now` | A | in the order the page makes them today |
| `a-fix` | A | with three order fixes that need no new layout: the SA2 scope step reads no labels, the State counts run beside the type counts, and the map hits start with the list |
| `b-sep` | B | the calls of `a-fix`, each on the index that now holds its items |
| `b` | B | as `b-sep`, with one facet call on `instance` in place of the type counts and the address count |
| `c` | C | the calls of `a-fix`, each on the index that now holds its items |

`a-fix` against `b-sep` isolates the layout, and `b-sep` against `b` the merged count. `a-now` against `a-fix` measures the order fixes alone.

## Cases

12 search texts (with the prefixes `fl`, `flo` and `flood` as typed), 6 views (Canberra city, ACT, Brisbane CBD, south-east Queensland, Australia, and Brisbane CBD with the scope Everywhere) and 2 lists (regions, articles): 144 cases. `run.py` holds them.

## Run it

The KG plane must be up (`just pattern::up`) for its sqlib on port 3035. Volume `kg-idxbench` is a copy of `kg-fuseki`, so the KG plane's own Fuseki keeps serving.

1. `docker volume create kg-idxbench`, then copy `kg-fuseki` into it.
2. `./fuseki.sh index b`
3. `python3 run.py sync`
4. For each layout: `./fuseki.sh start a`, `python3 run.py check a`, `python3 run.py time a 1`; the same with `b`; then a second round of `time` for each.
5. `python3 run.py compare` and `python3 run.py report`
6. `./fuseki.sh stop`

Only warm runs are timed: a cold run would drop the OS page cache of a shared machine. Each `time` run makes one untimed pass first, then three passes in a shuffled order.

## Results, 14 December 2026

Run on monstera, Fuseki limited to 6 CPUs and a 6 GB heap, two rounds per layout, interleaved. Time to the list, in ms, p50/p95 over 6 runs of each case. `results/` holds this run; `results/round1/` holds the first run, made before the empty-query change below.

| View | `a-now` | `a-fix` | `b-sep` | `b` |
| --- | --- | --- | --- | --- |
| Canberra city | 17/52 | 14/70 | 12/29 | 12/29 |
| ACT | 29/67 | 23/77 | 21/41 | 21/52 |
| Brisbane CBD | 18/53 | 16/72 | 14/32 | 14/35 |
| South-east Queensland | 39/87 | 32/91 | 31/110 | 32/127 |
| Australia | 40/123 | 41/117 | 45/150 | 44/150 |
| Everywhere, Brisbane CBD | 13/90 | 13/91 | 12/132 | 11/134 |
| All cases | 25/71 | 21/85 | 17/60 | 18/60 |

- **Empty text.** With nothing typed, the page sends `*`, a match-all query. On the instance index, `documents-facet` with `*` took 91 to 93 ms whether or not it had a type filter, and 7 ms with the query `docAll:*`, which matches the same text items. So with `*` the fork's facet costs what the whole index holds, filter or not (inferred from those timings, not from the fork's code). Plans other than `a-now` send `docAll:*`; it changes no answer in either layout. In the first run, before this change, layout B's text counts across Australia took 114 ms against 42 ms in layout A; after it, 6 ms against 65 ms.
- **Classification items** in the text index make layout A's text counts slow in a small view: they match nearly every area.
- **Addresses.** With nothing typed across Australia, the address count is the slowest call in both layouts: 108 ms in layout A and 141 ms in layout B at p50. A query that names a field (`addrFidKey:*`, `addrMb:*`) was slower. That count is the same for every visitor until the data changes.
- **Merged count.** One facet call for the text types and the addresses (`b`) saves 0.8 calls and no time.
- **Order fixes** (`a-now` to `a-fix`): list p50 25 to 21 ms, map p50 30 to 21 ms.

Answers (`results/differences.json`): every count, region page, State count, classification match and map hit agrees. In 8 of 144 cases, all searches of two words, the article page has the same total but a different order from the fifth to the 34th hit. The likely cause, not tested, is that the `docAll` field's BM25 statistics change when the classification items leave the index.

Not measured in this run: cold caches, deep paging, and layout C.

## Layout C on the slice

Layout C moves the classification items to `reference` and keeps addresses in their own index. Its Lucene directories carry the prefix `c-`, so the volume keeps those of A and B. Since 14 December 2026 `pattern/kg/queries` holds layout B, and `run.py` makes each layout's query texts from those files by index name.

The run writes to `results/slice-c/` (`export RESULTS=results/slice-c`), so its B times come from the same session as C. The 14 December times stay as they are.

1. `./fuseki.sh index c`
2. `python3 run.py sync`
3. For B and C: `./fuseki.sh start b`, `python3 run.py check b`; the same with `c`; then `python3 run.py compare b c`
4. Time B and C interleaved, with `./fuseki.sh start` before each: `time b 1`, `time c 1`, `time b 2`, `time c 2`
5. `python3 run.py report`, then `./fuseki.sh stop`

### Results, 15 December 2026

Run on monstera with the limits in `fuseki.sh`, two rounds per layout, interleaved. Time to the list, in ms, p50/p95 over 6 runs of each case. `results/slice-c/` holds this run. The list and map times are equal in every row.

| View | regions `b-sep` | regions `c` | articles `b-sep` | articles `c` |
| --- | --- | --- | --- | --- |
| Canberra city | 9/12 | 10/22 | 13/30 | 12/42 |
| ACT | 15/39 | 15/37 | 20/41 | 21/53 |
| Brisbane CBD | 10/29 | 11/27 | 14/31 | 14/45 |
| South-east Queensland | 23/114 | 23/91 | 28/115 | 27/93 |
| Australia | 40/165 | 41/123 | 41/160 | 42/129 |
| Everywhere, Brisbane CBD | 8/148 | 9/116 | 11/141 | 11/123 |
| All cases | 13/50 | 15/53 | 20/54 | 20/57 |

Per call, p50/p95 in ms (`summary.json`, `perCall`), `b-sep` against `c`: `documents-facet` 3.5/6.3 against 4.0/22.7, `documents-query` 5.9/24.3 against 6.2/37.1, `addresses-query` 9.3/38.9 against 9.6/37.5.

The indexer built layout C's three indexes in 1978 s: `reference` 457,672 entities, `text` 17,299 and `addresses` 3,354,648. On disk, `Lucene-c-reference` is 1003 MB, `Lucene-c-text` 53 MB and `Lucene-c-addresses` 565 MB; `Taxonomy-c-reference` is 7.7 MB.

Answers (`results/slice-c/differences-b-c.json`): every case passes `check` in both layouts. 16 of 144 cases differ, all in the article list. Each has the same total in both layouts; in 13 of them, 1 to 6 of the 40 articles on the first page differ, and in 3 the page holds the same articles in another order.
