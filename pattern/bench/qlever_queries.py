"""The QLever queries of the benchmark, as fixed parameterised texts.

Fuseki takes a whole search form as values: a Lucene query string and a CQL2-JSON filter. QLever
has no such argument, so each shape of form (how many words, how many facet clauses, whether an
area range or a box is set) is its own stored query, and the values are VALUES parameters:

- a word is a constant parameter (`VALUES ?000w1 { UNDEF }`), because QLever's text search needs
  the word as a constant in `ts:word`; sqlib writes it into the triple pattern;
- a facet clause is a (dimension, value) pair, `VALUES (?c1p ?c1v) { (UNDEF UNDEF) }`; several rows
  are an OR within the facet, several clauses an AND across facets;
- an area range is `VALUES (?amin ?amax)`, a box `VALUES (?bx0 ?by0 ?bx1 ?by1 ?box)`, where ?box is
  the same box as a CRS84 WKT polygon for geof:sfIntersects;
- the dimensions to count are `VALUES ?dim { UNDEF }`, and a page size is `LIMIT 0001`.

Mode "views" reads the materialized views of qlever/views.py; mode "plain" (system qlever-plain)
reads the triples, so the two show what the views buy. `texts()` returns every query the
workload can ask for, keyed by name: `<template>/<mode>/w<words>c<clauses>a<area>b<box>`.
"""

from __future__ import annotations

PREFIXES = """PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX geof: <http://www.opengis.net/def/function/geosparql/>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX schema: <http://schema.org/>
PREFIX asgs: <https://example.org/asgs/def#>
PREFIX pat: <https://example.org/pattern#>
PREFIX txt: <https://example.org/asgs/text/def#>
PREFIX plc: <https://example.org/asgs/places/def#>
PREFIX ts: <https://qlever.cs.uni-freiburg.de/textSearch/>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
"""

MODES = ("views", "plain")
BOX_FILTER = "FILTER(?_x1 >= ?bx0 && ?_x0 <= ?bx1 && ?_y1 >= ?by0 && ?_y0 <= ?by1)\n    FILTER(geof:sfIntersects(?_w, ?box))"


def key(w: int, c: int, a: int, b: int) -> str:
    return f"w{w}c{c}a{a}b{b}"


def words(w: int, score: bool = False) -> str:
    if not w:
        return ""
    decl = " ".join(f"VALUES ?000w{i} {{ UNDEF }}" for i in range(1, w + 1))
    parts = " ; ".join(f"ts:contains [ ts:word ?000w{i}" + (f" ; ts:score ?_sc{i}" if score else "") + " ]"
                       for i in range(1, w + 1))
    return f"{decl}\n    SERVICE ts: {{ ?_t {parts} ; ts:contains [ ts:entity ?s ] }}"


def feature_set(mode: str, w: int, c: int, a: int, b: int) -> str:
    out = []
    if w:
        out.append(words(w))
    for i in range(1, c + 1):
        out.append(f"VALUES (?c{i}p ?c{i}v) {{ (UNDEF UNDEF) }}")
        out.append(f"SERVICE view:mv-feature-values {{ [ view:column-p ?c{i}p ; view:column-v ?c{i}v ; view:column-s ?s ] }}"
                   if mode == "views" else f"?s ?c{i}p ?c{i}v .")
    if a:
        out.append("VALUES (?amin ?amax) { (UNDEF UNDEF) }")
        out.append("?s asgs:areaAlbersSqKm ?_area FILTER(?_area >= ?amin && ?_area < ?amax)")
    if b:
        out.append("VALUES (?bx0 ?by0 ?bx1 ?by1 ?box) { (UNDEF UNDEF UNDEF UNDEF UNDEF) }")
        # The form's layers again, so the scan reads only those layers before the exact test:
        # an AUS or state polygon costs QLever 1 to 5 s to test. Left out, it is unconstrained.
        if mode == "views":
            out.append("VALUES ?vlayer { UNDEF }")
        out.append("SERVICE view:mv-viewport { [ view:column-layer ?vlayer ; view:column-fid ?_vf ; view:column-minLon ?_x0 ; "
                   "view:column-minLat ?_y0 ; view:column-maxLon ?_x1 ; view:column-maxLat ?_y1 ; view:column-s ?s ; "
                   "view:column-w ?_w ] }" if mode == "views" else
                   "?s pat:minLon ?_x0 ; pat:minLat ?_y0 ; pat:maxLon ?_x1 ; pat:maxLat ?_y1 ; geo:hasDefaultGeometry/geo:asWKT ?_w .")
        out.append(BOX_FILTER)
    # Only features: text records and the area triples also cover documents, SALs and LGAs. The
    # views hold features only.
    if mode == "plain" or not (c or b):
        out.append("?s pat:layer ?_sl .")
    return "\n    ".join(out)


FACET = {
    "views": "SERVICE view:mv-feature-facets { [ view:column-s ?s ; view:column-p ?dim ; view:column-v ?v ] }",
    "plain": "{ ?s ?dim ?v } UNION { ?s skos:broaderTransitive ?v . ?v pat:layer ?dim "
             "FILTER(CONTAINS(STR(?v), CONCAT(\"/\", STR(?dim), \"/\"))) }",
}


def feature_queries(shapes: list[tuple[int, int, int, int]]) -> dict[str, tuple[str, str]]:
    out = {}
    for mode in MODES:
        for w, c, a, b in shapes:
            k = key(w, c, a, b)
            s = feature_set(mode, w, c, a, b)
            out[f"page/{mode}/{k}"] = (
                f"""{PREFIXES}SELECT ?s ?layer ?fid ?code WHERE {{
  {{ SELECT DISTINCT ?s WHERE {{
    {s}
  }} }}
  ?s pat:layer ?layer ; pat:fid ?fid ; dcterms:identifier ?code .
}} ORDER BY ?code ?s LIMIT 0001
""", f"K1 page: the features of a search form with {w} words, {c} facet clauses, area range {a}, box {b}, "
     f"ordered by code, first LIMIT 1 rows. Mode {mode}.")
            out[f"count/{mode}/{k}"] = (
                f"""{PREFIXES}SELECT (COUNT(DISTINCT ?s) AS ?total) WHERE {{
    {s}
}}
""", f"K1 total: the number of features of a search form with {w} words, {c} clauses, area {a}, box {b}. Mode {mode}.")
            out[f"facets/{mode}/{k}"] = (
                f"""{PREFIXES}SELECT ?dim ?v (COUNT(DISTINCT ?s) AS ?n) WHERE {{
  {{ SELECT DISTINCT ?s WHERE {{
    {s}
  }} }}
  VALUES ?dim {{ UNDEF }}
  {FACET[mode]}
}} GROUP BY ?dim ?v
""", f"K2, K4, K5: counts per value of each dimension ?dim (a predicate IRI, or a level literal such as \"sa4\" "
     f"for the ancestor at that level) over the features of a form with {w} words, {c} clauses, area {a}, "
     f"box {b}. Mode {mode}.")
        out[f"fids/{mode}/viewport"] = (
            f"""{PREFIXES}SELECT DISTINCT ?fid WHERE {{
  VALUES ?layer {{ UNDEF }}
  VALUES (?bx0 ?by0 ?bx1 ?by1 ?box) {{ (UNDEF UNDEF UNDEF UNDEF UNDEF) }}
  {"SERVICE view:mv-viewport { [ view:column-layer ?layer ; view:column-fid ?fid ; view:column-minLon ?_x0 ; view:column-minLat ?_y0 ; view:column-maxLon ?_x1 ; view:column-maxLat ?_y1 ; view:column-w ?_w ] }" if mode == "views" else "?s pat:layer ?layer ; pat:fid ?fid ; pat:minLon ?_x0 ; pat:minLat ?_y0 ; pat:maxLon ?_x1 ; pat:maxLat ?_y1 ; geo:hasDefaultGeometry/geo:asWKT ?_w ."}
  {BOX_FILTER}
}} ORDER BY ?fid LIMIT 0001
""", f"K3: the fids of one layer whose geometry intersects a box, ascending, at most LIMIT 1. Mode {mode}.")
    out["agg/views/all"] = (
        f"""{PREFIXES}SELECT ?dim ?v ?n WHERE {{
  VALUES ?dim {{ UNDEF }}
  SERVICE view:mv-feature-agg {{ [ view:column-p ?dim ; view:column-v ?v ; view:column-n ?n ] }}
}}
""", "K6: the filters panel with no filter, from the aggregate view: count per value of each dimension ?dim.")
    out["agg/plain/all"] = (out["facets/plain/w0c0a0b0"][0],
                            "K6 in mode plain: the facets query with no filter.")
    return out


DOC_TYPES = "VALUES ?_dt { txt:WikipediaArticle plc:HeritagePlace plc:DisasterEvent } ?s a ?_dt ."


def doc_set(op: str, w: int, c: int) -> str:
    """Matching text items with ?score. op: and (all words in the item) or or (any)."""
    out = []
    if op == "and":
        out.append(words(w, score=True))
        out.append("BIND(" + " + ".join(f"?_sc{i}" for i in range(1, w + 1)) + " AS ?score)")
    for i in range(1, c + 1):
        out.append(f"VALUES (?c{i}p ?c{i}v) {{ (UNDEF UNDEF) }}")
        out.append(f"SERVICE view:mv-document-values {{ [ view:column-p ?c{i}p ; view:column-v ?c{i}v ; view:column-s ?s ] }}")
    out.append(DOC_TYPES)
    return "\n    ".join(out)


def or_set(w: int) -> str:
    """Items with any of the words, score summed over the words they have (as Lucene's OR does)."""
    decl = " ".join(f"VALUES ?000w{i} {{ UNDEF }}" for i in range(1, w + 1))
    branches = " UNION ".join(
        f"{{ SERVICE ts: {{ ?_t ts:contains [ ts:word ?000w{i} ; ts:score ?_sc ] ; ts:contains [ ts:entity ?s ] }} }}"
        for i in range(1, w + 1))
    return f"""{{ SELECT ?s (SUM(?_sc) AS ?score) WHERE {{
      {decl}
      {branches}
      {DOC_TYPES}
    }} GROUP BY ?s }}"""


def document_queries() -> dict[str, tuple[str, str]]:
    out = {}
    shapes = [("and", 1, 0), ("and", 2, 0), ("and", 1, 1), ("or", 2, 0)]
    for op, w, c in shapes:
        k = f"{op}{w}c{c}"
        s = doc_set(op, w, c) if op == "and" else or_set(w)
        out[f"dpage/views/{k}"] = (
            f"""{PREFIXES}SELECT ?s ?score ?title ?url ?chars WHERE {{
  {{ SELECT ?s ?score WHERE {{
    {s}
  }} ORDER BY DESC(?score) ?s LIMIT 0001 }}
  OPTIONAL {{ ?s dcterms:title ?title }}
  OPTIONAL {{ ?s schema:url ?url }}
  OPTIONAL {{ ?s txt:characters ?chars }}
}} ORDER BY DESC(?score) ?s
""", f"W1, W3, W5 page: text items matching {w} words ({op}) and {c} area clauses, by BM25 score, first LIMIT 1.")
        out[f"dcount/views/{k}"] = (
            f"""{PREFIXES}SELECT (COUNT(DISTINCT ?s) AS ?total) WHERE {{
    {s}
}}
""", f"W1, W3, W5 total: the number of text items matching {w} words ({op}) and {c} area clauses.")
        out[f"dfacets/views/{k}"] = (
            f"""{PREFIXES}SELECT ?dim ?v (COUNT(DISTINCT ?s) AS ?n) WHERE {{
  {{ SELECT DISTINCT ?s WHERE {{
    {s}
  }} }}
  VALUES ?dim {{ UNDEF }}
  SERVICE view:mv-document-facets {{ [ view:column-s ?s ; view:column-p ?dim ; view:column-v ?v ] }}
}} GROUP BY ?dim ?v
""", f"W2: counts per value of each dimension ?dim (rdf:type, or a level literal \"ste\", \"sa4\") over the text items "
     f"matching {w} words ({op}) and {c} area clauses.")
    return out


def control_queries(kg_queries) -> dict[str, tuple[str, str]]:
    """K7, K8 and W4: the Fuseki stored queries, with K7's luc:query replaced by a triple pattern."""
    feature = (kg_queries / "pattern-feature.rq").read_text()
    feature = feature.replace('  VALUES ?filter { UNDEF }\n  (?hit ?f) luc:query ("reference" "default" "*" ?filter "" 1 0) .\n',
                              '  VALUES (?layer ?fidv) { (UNDEF UNDEF) }\n  ?f pat:layer ?layer ; pat:fid ?fidv .\n')
    assert "luc:query" not in feature.split("WHERE", 1)[1], "pattern-feature.rq changed; update control_queries"
    return {
        "control/feature": (feature, "K7: pattern-feature with the feature chosen by layer and fid instead of luc:query."),
        "control/export": ((kg_queries / "pattern-export-rdf.rq").read_text(), "K8: pattern-export-rdf unchanged."),
        "control/item-fids": ((kg_queries / "documents-item-fids.rq").read_text(), "W4: documents-item-fids unchanged."),
    }
