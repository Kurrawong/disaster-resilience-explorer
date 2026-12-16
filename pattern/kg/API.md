# KG queries: API for clients

The KG plane answers every question through sqlib stored queries, each a published sqlib
tool. The query texts are fixed: every `luc:query` or `luc:facet` argument is a value, so the
caller builds the Lucene query string and the CQL2-JSON filter. No response carries WKT, except
`pattern-export-rdf`.

## Base URLs

| What | URL | Who calls it |
| --- | --- | --- |
| Front door (Caddy, gzip and zstd) | `http://127.0.0.1:3080` | browsers and scripts |
| sqlib, direct (no compression) | `http://127.0.0.1:3035` | bootstrap, debugging |
| Fuseki SPARQL (no sqlib) | `http://127.0.0.1:3330/pattern/sparql` | checks and measurements only |

The same URLs are in `$PATTERN_DATA/kg-endpoints.json` (written by `just pattern::up`). sqlib sends
`Access-Control-Allow-Origin: *`, so a page calls the front door directly.

## Calling a tool

```
GET {front}/tools/asgs-pattern/{tool}?{param}={value}&...&f={format}
```

- `f` is `json` (SPARQL results JSON, the default), `csv`, `tsv` or `xml`.
- With `Accept-Encoding: gzip` (browsers send it) the response is
  `Content-Encoding: gzip`. `fetch` decompresses it.
- Every value is a plain query-string value. A list parameter (only `iris`) is
  the key repeated. `fields`, `facets` and `filter` are JSON, URL-encoded.
- `{front}/tools/asgs-pattern/openapi.json` is the OpenAPI 3.1 document.
- An error is a non-2xx status with a JSON body `{"error": "..."}`. Fuseki
  errors (a bad Lucene query, for example) come back as a 5xx.

The same query also runs through `POST {front}/execute` with a JSON body
`{"targetId": "urn:asgs-pattern:query:<tool>", "backendId":
"urn:asgs-pattern:backend:fuseki", "arguments": [<SPARQL results JSON, one per
parameter>]}` and the format in the `Accept` header. The published tools are
simpler.

## Values the caller builds

| Param | Meaning |
| --- | --- |
| `fields` | JSON list of the field IRIs the query searches. Regions: `["urn:jena:lucene:field#label","urn:jena:lucene:field#labelPrefix","urn:jena:lucene:field#codePrefix"]` (name, name prefixes, code prefixes). Text: `docTitle`, `docAbstract`, `docBody`. Default `"default"`. |
| `query` | Lucene query string over those fields: `braid*`, `"gold rush"`, `codePrefix:1010`, `docTitle:(gold)^3 OR (gold)`. Escape `+ - & \| ! ( ) { } [ ] ^ " ~ * ? : \ /` in user text. Default `*`. |
| `filter` | CQL2-JSON over the index fields, as `{"property":"urn:jena:lucene:field#<name>"}`: `and`, `or`, `not`, `=`, `in`, `<`, `<=`, `>`, `>=`, and `s_intersects` on `location` with `{"bbox":[minLon,minLat,maxLon,maxLat]}`. An unknown field is refused. |
| `facets` | JSON list of the fields to count, or range objects such as `{"field":"urn:jena:lucene:field#area","ranges":[null,1,10,null]}`. |

Region fields: `layer`, `entityType`, `changeLabel`, `ancestor`, `ancSte` to `ancSa1`, `parent`,
`area`, `code`, `cell` and `cell5` to `cell8`, `location`. Text fields: `docType`, `docSte`,
`docSa4`, `docSa3`, `docSa2`, `docRegion`, `docChars`.

## Indexes

The store has two Lucene indexes. The search and facet tools (`features-query`, `documents-query`,
`addresses-query`, `facet`) take the index as their `index` argument; each other tool reads one
index.

| Index | Holds | Tools |
| --- | --- | --- |
| `reference` | regions, suburbs and councils; classification items | `features-query`, `features-facet-drilldown`, `features-fids`, `pattern-feature`, `item-values`; `documents-query` and `facet` with `index=reference` |
| `instance` | text items (articles, heritage places, disaster events); G-NAF addresses | `addresses-query`, `addresses-fids`; `documents-query` and `facet` with `index=instance` |

Each index holds more than one kind of item, so a caller filters on the kind:

- Region calls filter `layer`, as before.
- Text calls filter `docType` to `https://example.org/asgs/text/def#WikipediaArticle`,
  `https://example.org/asgs/places/def#HeritagePlace` and `https://example.org/asgs/places/def#DisasterEvent`.
- Address calls filter `docType` = `https://example.org/asgs/gnaf/def#Address`.
- Classification item calls send `documents-query` with `index=reference` and filter `docType` =
  `https://example.org/asgs/stat/def#ClassificationItem`.

With no words, a text call sends `docAll:*` in place of `*`. Both match the same text items, and a
facet over `docAll:*` takes about 7 ms against about 92 ms for `*`
(`../bench/layout/README.md`, "Empty text").

## Tools

| Tool | One VALUES row of | Returns |
| --- | --- | --- |
| `features-query` | index (default `reference`), fields, query, filter, sort, limit, offset, after | total, rank, cursor, iri, layer_, fid, code |
| `facet` | index (default `reference`), fields, query, facets, filter, maxValues | field, value, low, high, count; sideways. A field the index does not hold gives no rows |
| `features-facet-drilldown` | fields, query, facets, filter, maxValues | field, value, low, high, count, under the whole filter: counts per area (`ancSa3`) or per cell (`cell6`) |
| `features-fids` | fields, query, filter, limit | fid, ascending, from the fidKey doc value (use `f=tsv`) |
| `pattern-feature` | filter (layer and fid) | rows of f, p, value, layer: the feature's values by predicate, and the areas it lies in with their layer |
| `pattern-export-rdf` | iris | the features and their geometry nodes as RDF |
| `source-runs` | source (a list) | source, run, job: the sqlib etl runs that read each source download |
| `documents-query` | index (default `instance`), fields, query, filter, sort, limit, offset | total, rank, iri, url, score, chars |
| `documents-item` | item | rows of p, value, class, fid, measure: the item's values by predicate, its regions and SA2s, its impacts |
| `documents-text` | item | the item's full text |
| `documents-item-fids` | item | the Mesh Block fids of the item's region |
| `addresses-query` | index (default `instance`), fields, query, filter, sort, limit, offset, after | total, rank, cursor, iri, fid, label, mb |
| `addresses-fids` | fields, query, filter, limit | fid, ascending, from the addrFidKey doc value (use `f=tsv`) |
| `labels` | iri (a list) | iri, p, label: names by skos:prefLabel, rdfs:label, dcterms:title or schema:name |
| `labels-export` | none | every name except those of addresses and Mesh Blocks, as RDF, for the label cache |

Each tool's description in `{front}/tools/asgs-pattern/openapi.json` gives its defaults and row
shapes. The tools return IRIs: the page takes names from the label cache (`just pattern::labels`,
rdf-label-cache on port 8787) and calls `labels` for the IRIs the cache does not hold. `luc:facet` takes the count mode only as a constant, so sideways and drill-down counts are
two queries.

Example, SA2s whose name starts with "braid":

```
GET {front}/tools/asgs-pattern/features-query
  ?fields=["urn:jena:lucene:field#label","urn:jena:lucene:field#labelPrefix","urn:jena:lucene:field#codePrefix"]
  &query=braid*
  &filter={"op":"=","args":[{"property":"urn:jena:lucene:field#layer"},"sa2"]}
  &limit=5
```
