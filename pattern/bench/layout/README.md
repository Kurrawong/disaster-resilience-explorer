# Three Lucene indexes against two

This benchmark times the Area Brief's refresh on two layouts of the KG's Lucene indexes, with the same data, the same Fuseki image and the same limits. pm decision `index-layout-measure-three-plans` in project `spatial-kg-pattern` records the method.

| Layout | Indexes | Config |
| --- | --- | --- |
| A | `features` (regions, suburbs and councils), `documents` (text items, places, events, classification items), `addresses` (G-NAF) | `config-a.ttl`, a copy of `pattern/kg/config.ttl` |
| B | `reference` (regions, suburbs and councils, classification items), `instance` (text items, places, events, addresses) | `config-b.ttl` |

Every field and shape is the same in both layouts. Layout B also indexes an address's `rdf:type` as `docType`, so one facet call on `instance` counts every text type and the addresses.

## Plans

A refresh is what `refresh()` and `refreshHits()` in `pattern/stacks/web/src/main.ts` send after a search or a pan: feature facets, the first page of regions, the text type counts (after the SA2s in view are found), the article page and its State counts when the article list is open, classification items that match the words, the address count, and the map's hits.

| Plan | Layout | Calls |
| --- | --- | --- |
| `a-now` | A | in the order the page makes them today |
| `a-fix` | A | with three order fixes that need no new layout: the SA2 scope step reads no labels, the State counts run beside the type counts, and the map hits start with the list |
| `b-sep` | B | the calls of `a-fix`, each on the index that now holds its items |
| `b` | B | as `b-sep`, with one facet call on `instance` in place of the type counts and the address count |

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

Run on monstera, Fuseki limited to 6 CPUs and a 6 GB heap, two rounds per layout, interleaved. Time to the list, in ms, p50/p95 over 6 runs of each case (`results/summary.json`; raw times in `results/times-*.json.gz`):

| View | `a-now` | `a-fix` | `b-sep` | `b` |
| --- | --- | --- | --- | --- |
| Canberra city | 14/49 | 13/47 | 11/15 | 11/15 |
| ACT | 26/61 | 21/53 | 19/40 | 19/45 |
| Brisbane CBD | 15/50 | 14/46 | 12/29 | 12/34 |
| South-east Queensland | 34/95 | 27/90 | 27/109 | 29/112 |
| Australia | 38/126 | 38/125 | 42/190 | 41/199 |
| Everywhere, Brisbane CBD | 11/87 | 11/85 | 11/189 | 10/198 |
| All cases | 23/68 | 18/58 | 15/113 | 17/115 |

- The order fixes alone (`a-now` to `a-fix`) take the list p50 from 23 to 18 ms and the map p50 from 28 to 18 ms, with 0.8 fewer calls.
- Classification items in the text index are what make layout A's text counts slow in a small view. With nothing typed or a code typed, `documents-facet` takes 40 ms at p95 in Canberra city in layout A, and 4 ms in layout B, where those items are in `reference`.
- Addresses beside the text items are what make layout B slow in a broad view with nothing typed, which is how the page opens. Across Australia, the text type counts take 42 ms in layout A and 114 ms in layout B, and the address count 109 ms against 147 ms. The merged count call (`b`) takes 132 ms and saves 0.9 calls, so it does not pay.
- With a word typed, the layouts are within 2 ms of each other.

Answers (`results/differences.json`): every count, region page, State count, classification match and map hit agrees. In 8 of 144 cases, all searches of two words, the article page has the same total but a different order from the fifth to the 34th hit. The likely cause, not tested, is that the `docAll` field's BM25 statistics change when the classification items leave the index.

Not measured: cold caches, deep paging, and a layout with three indexes where the classification items move to `reference` and addresses keep their own index.
