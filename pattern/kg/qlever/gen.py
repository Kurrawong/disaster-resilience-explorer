"""Write pattern/kg/qlever/queries/: the QLever queries that answer the app's search and facet
calls, which Fuseki answers with its Lucene property functions (luc:query, luc:facet).

Each query is fixed text with sqlib parameters. A Lucene query string becomes 0, 1 or 2 search
words, each a sqlib constant parameter (?000w1, ?000w2), because QLever's text search needs a
literal there; so each call shape has one query per word count. A CQL2 filter becomes VALUES
parameters (layer, fid, anc, ste, type, area) and a box. For addresses, which are points, the box
and the features' bounding boxes are tested against four numbers (x0 y0 x1 y1); the queries
with a box are separate files (-box), so a query without one has no box filter to skip. Fuseki's answer carries the total; a
QLever query cannot return a page and its total, so each page query has a count query beside it.

Run: python3 gen.py   (writes queries/*.rq and queries/descriptions.json, each query's sqlib description)
"""

import json
from pathlib import Path

OUT = Path(__file__).parent / "queries"
HEAD = """PREFIX pat: <https://example.org/pattern#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX qlv: <https://example.org/qlever#>
PREFIX ts: <https://qlever.cs.uni-freiburg.de/textSearch/>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
"""
WORDS = {0: "no", 1: "1", 2: "2"}


def word_params(n: int) -> str:
    return "".join(f"  VALUES ?000w{i} {{ UNDEF }}\n" for i in range(1, n + 1))


def text(marker: str, n: int, any_word: bool = False) -> str:
    """The text search: every word in one record, or (any_word) either word. marker names the kind
    of entity, which the query's view restricts."""
    if n == 0:
        return "  BIND (0 AS ?score)\n"
    # The marker word (extras.py) is left out: each query joins a view of one kind of entity, which
    # already keeps to that kind, and the marker's posting list (15 million records for _address_)
    # was one more list to intersect.
    one = lambda ws: ('SERVICE ts: { ?t '
                      + " ; ".join(f"ts:contains [ ts:word ?000w{i} ]" for i in ws)
                      + " ; ts:contains [ ts:entity ?iri ; ts:score ?score ] }")
    if any_word and n == 2:
        return f"  {{ {one([1])} }}\n  UNION\n  {{ {one([2])} }}\n"
    return f"  {one(range(1, n + 1))}\n"


FEATURE_VIEW = ("  SERVICE view:mv-feature { [ view:column-iri ?iri ; view:column-layer ?layer ; view:column-fid ?fid ; "
                "view:column-code ?code ; view:column-minX ?minX ; view:column-minY ?minY ; view:column-maxX ?maxX ; "
                "view:column-maxY ?maxY ] }\n")
# An optional filter is a variant of its own (-anc, -area), not `!BOUND(?x) || EXISTS {…}`: QLever
# computes the EXISTS over the whole view (3.2 million rows of mv-feature-anc, 30 million of
# mv-doc-area) before it tests BOUND, which made a facet without the filter take 0.6 to 1.2 s.
ANC = "  SERVICE view:mv-feature-anc { [ view:column-anc ?anc ; view:column-iri ?iri ] }\n"
# The box test is on bounding boxes. QLever's exact test (geof:sfIntersects) took 5.6 to 6.7 s for
# each new box on the ACT slice, because it intersects every polygon in the index with the box;
# the bounding-box test takes 1 to 4 ms and keeps up to 0.5 % more features than Fuseki's.
FEATURE_BOX = "  FILTER (?maxX >= ?x0 && ?minX <= ?x1 && ?maxY >= ?y0 && ?minY <= ?y1)\n"


# Fuseki's luc:facet counts sideways: the counts for a field ignore the filter on that field, so
# the layer facet lists every layer the other conditions allow. The facet queries do the same for
# layer and ancSte, the two faceted fields a filter can name, with one UNION branch per kind of field.
# A branch that keeps a filter has that filter's parameter inside it, under a name of its own
# (?layer, ?layer2; ?anc, ?anc2), because sqlib fills only the first VALUES slot of a variable. A
# layer list outside the branches joined no column in the layer branch, so QLever crossed every
# feature with each of the 9 layers before it filtered (2.2 to 2.7 s nationally with no words).
FACET = "SERVICE view:mv-feature-facet { [ view:column-iri ?iri ; view:column-field ?field ; view:column-value ?value ] }"


def features_facet(n: int, box: bool, anc: bool) -> str:
    p = word_params(n) + "  VALUES ?fid { UNDEF }\n"
    if box:
        p += "  VALUES (?x0 ?y0 ?x1 ?y1) { (UNDEF UNDEF UNDEF UNDEF) }\n"
    # The box and the words apply to every branch, so they stay outside; a filter inside a branch
    # would not see VALUES outside it.
    view = FEATURE_VIEW.replace("view:column-layer ?layer", "view:column-layer ?flayer") + (FEATURE_BOX if box else "")
    layer = lambda v: f"VALUES ?{v} {{ UNDEF }}\n    SERVICE view:mv-feature {{ [ view:column-iri ?iri ; view:column-layer ?{v} ] }}\n    "
    ancf = lambda v: f"VALUES ?{v} {{ UNDEF }}\n    " + ANC.strip().replace("?anc ", f"?{v} ") + "\n    "
    branches = [
        # The layer counts: every layer, under the ancestor filter.
        (ancf("anc2") if anc else "") + FACET + "\n    FILTER (?field = pat:layer)",
        # Every other field: under the layer filter and the ancestor filter.
        layer("layer") + (ancf("anc") if anc else "") + FACET
        + "\n    FILTER (?field != pat:layer" + (" && ?field != skos:broaderTransitive" if anc else "") + ")",
    ]
    if anc:
        # The ancSte counts: every ancestor, under the layer filter.
        branches.append(layer("layer2") + FACET + "\n    FILTER (?field = skos:broaderTransitive)")
    return p + text("_feature_", n) + view + "  {\n    " + "\n  }\n  UNION\n  {\n    ".join(branches) + "\n  }\n"


def features(n: int, box: bool, anc: bool = False) -> str:
    p = word_params(n) + "  VALUES ?layer { UNDEF }\n  VALUES ?fid { UNDEF }\n" + ("  VALUES ?anc { UNDEF }\n" if anc else "")
    if box:
        p += "  VALUES (?x0 ?y0 ?x1 ?y1) { (UNDEF UNDEF UNDEF UNDEF) }\n"
    return p + text("_feature_", n) + FEATURE_VIEW + (FEATURE_BOX if box else "") + (ANC if anc else "")


ADDRESS_VIEW = ("  SERVICE view:mv-address { [ view:column-iri ?iri ; view:column-fid ?fid ; view:column-ste ?ste ; "
                "view:column-lon ?lon ; view:column-lat ?lat ] }\n")
ADDRESS_BOX = "  FILTER (?lon >= ?x0 && ?lon <= ?x1 && ?lat >= ?y0 && ?lat <= ?y1)\n"
# With no words, the box comes first, as constant parameters on the bounding-box triples: QLever
# keeps ?b qlv:minX ?lon sorted by ?lon, and skips the blocks outside a constant range. Filtering
# the 15 million rows of mv-address instead took 6.3 s for a page and its total.
ADDRESS_BOX_FIRST = ("  ?b qlv:minX ?lon .\n  FILTER (?lon >= ?000x0 && ?lon <= ?000x1)\n"
                     "  ?b qlv:of ?iri ; qlv:minY ?lat .\n  FILTER (?lat >= ?000y0 && ?lat <= ?000y1)\n"
                     "  SERVICE view:mv-address { [ view:column-iri ?iri ; view:column-fid ?fid ; view:column-ste ?ste ] }\n")


def addresses(n: int, box: bool) -> str:
    if box and n == 0:
        return ("  VALUES ?ste { UNDEF }\n" + "".join(f"  VALUES ?000{v} {{ UNDEF }}\n" for v in ("x0", "y0", "x1", "y1"))
                + text("_address_", 0) + ADDRESS_BOX_FIRST)
    return (word_params(n) + "  VALUES ?ste { UNDEF }\n"
            + ("  VALUES (?x0 ?y0 ?x1 ?y1) { (UNDEF UNDEF UNDEF UNDEF) }\n" if box else "")
            + text("_address_", n) + ADDRESS_VIEW + (ADDRESS_BOX if box else ""))


# Fuseki keeps classification items in its reference index and the other documents in its instance
# index (config.ttl), so a documents query counts one index's documents: the classes of that index,
# matched against mv-doc's class column. (A view cannot hold a string the index lacks, such as a name.)
DOC_VIEW = "  SERVICE view:mv-doc { [ view:column-iri ?iri ; view:column-type ?type ; view:column-class ?class ] }\n"
DOC_AREA = "  SERVICE view:mv-doc-area { [ view:column-area ?area ; view:column-iri ?iri ] }\n"


def documents(n: int, facet: bool = False, area: bool = False) -> str:
    view = DOC_VIEW + (DOC_AREA if area else "")
    if facet:
        # Sideways, as in features: the type facet ignores the type filter, so ?type is unused.
        view = view.replace("view:column-type ?type", "view:column-type ?value")
    return (word_params(n) + "  VALUES ?class { UNDEF }\n  VALUES ?type { UNDEF }\n" + ("  VALUES ?area { UNDEF }\n" if area else "")
            + text("_doc_", n, any_word=True) + view)


# A stored query of pattern/kg/queries that QLever answers faster through a view. It takes the same
# parameters as the original, so the app's call runs unchanged.
SEIFA = """PREFIX qb: <http://purl.org/linked-data/cube#>
PREFIX stat: <https://example.org/asgs/stat/def#>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
SELECT ?index ?decile ?estimate ?low ?high ?regions WHERE {
  {
    SELECT ?index ?decile (SUM(?v * ?share) AS ?estimate) (SUM(?v * ?lo) AS ?low) (SUM(?v * ?hi) AS ?high)
      (COUNT(DISTINCT ?sa1) AS ?regions) WHERE {
      VALUES (?sa1 ?share ?shareLow ?shareHigh) { (UNDEF UNDEF UNDEF UNDEF) }
      VALUES ?index { UNDEF }
      ?obs stat:region ?sa1 ;
        qb:dataSet <https://example.org/asgs/stat/dataset/census2021-persons> ;
        stat:value ?v .
      SERVICE view:mv-sa1-seifa { [ view:column-sa1 ?sa1 ; view:column-index ?index ; view:column-decile ?decile ] }
      BIND (COALESCE(?shareLow, ?share) AS ?lo)
      BIND (COALESCE(?shareHigh, ?share) AS ?hi)
    } GROUP BY ?index ?decile
  }
}
ORDER BY ?index ?decile
"""


# QLever's version of pattern/kg/queries/pattern-export-rdf.rq is two queries, run one after the
# other with the same parameter: the subjects' own triples, then their geometries' triples. In one
# query the geometry was an OPTIONAL, which QLever computed for every feature before it joined the
# subjects (301,000 rows on the ACT slice, about 1 s nationally for any 15 IRIs); on its own the
# geometry part joins the subjects first. ACT slice, 15 SA1s: 37 ms, now 4 ms and 16 ms.
EXPORT = """CONSTRUCT { ?iris ?p ?o . } WHERE {
  VALUES ?iris { UNDEF }
  ?iris ?p ?o .
}
"""
EXPORT_GEOMETRY = """PREFIX geo: <http://www.opengis.net/ont/geosparql#>
CONSTRUCT { ?g ?gp ?go . } WHERE {
  VALUES ?iris { UNDEF }
  ?iris geo:hasGeometry|geo:hasDefaultGeometry ?g .
  ?g ?gp ?go .
}
"""


STUDY_AREA = """PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
CONSTRUCT { ?s ?p ?o } WHERE {
  VALUES ?source { UNDEF }
  SERVICE view:mv-study-area { [ view:column-source ?source ; view:column-s ?s ; view:column-p ?p ; view:column-o ?o ] }
}
"""


# With no search words every score is 0, and Fuseki's page then comes in index order; sorting the
# matches by IRI (15 million addresses in the national map of Australia) only to return one page
# took most of the page's time, so a page with no words has no order.
ORDER = {True: " ORDER BY DESC(?score) ?iri", False: ""}


# Each query's sqlib description, which library.mjs stores; the query texts carry no comments.
DESCRIPTIONS = {
    "area-seifa-deciles": "area-seifa-deciles, with each SA1's SEIFA deciles (those of its SA2) from the view mv-sa1-seifa.",
    "pattern-export-rdf": "pattern-export-rdf for QLever, part 1 of 2: the subjects' own triples.",
    "pattern-export-rdf-geometry": "pattern-export-rdf for QLever, part 2 of 2: the triples of the subjects' geometries.",
    "study-area-of-source": "QLever's version of pattern/kg/queries/study-area-of-source.rq, with the same parameter and answer. "
    "The original reads GRAPH ?area { ?s ?p ?o } with ?area found by a join. QLever scans and sorts every quad by graph for "
    "that (8.8 million on the ACT slice; it ran out of memory on the national KG's 247 million in every load of 2026-12-15). "
    "Only a constant graph name avoids the scan, and sqlib cannot fill one there, so the view mv-study-area holds each "
    "study area's quads by the source it came from.",
}


def write(name: str, description: str, select: str, body: str, tail: str) -> None:
    DESCRIPTIONS[name] = description
    (OUT / f"{name}.rq").write_text(f"{HEAD}{select} WHERE {{\n{body}}}{tail}\n")


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for f in OUT.glob("*.rq"):
        f.unlink()
    for n in (0, 1, 2):
        w = f"{WORDS[n]} search word" + ("" if n == 1 else "s")
        for box in (False, True):
          for anc in (False, True):
            sfx = f"{n}" + ("-box" if box else "") + ("-anc" if anc else "")
            where = (", in a box" if box else "") + (", under an ancestor" if anc else "")
            b = features(n, box, anc=anc)
            write(f"features-query-{sfx}", f"features-query, {w}{where}: a page of features" + (", best score first." if n else "."),
                  "SELECT DISTINCT ?iri ?layer ?fid ?code ?score", b, ORDER[bool(n)] + " LIMIT 0001")
            write(f"features-count-{sfx}", f"features-query's total, {w}{where}.", "SELECT (COUNT(DISTINCT ?iri) AS ?total)", b, "")
            write(f"features-facet-{sfx}", f"features-facet, {w}{where}: features per value of layer (pat:layer), entityType "
                  "(rdf:type), changeLabel (asgs:changeLabel) and ancSte (skos:broaderTransitive).",
                  "SELECT ?field ?value (COUNT(DISTINCT ?iri) AS ?count)", features_facet(n, box, anc),
                  " GROUP BY ?field ?value")
          sfx = f"{n}-box" if box else f"{n}"
          where = ", in a box" if box else ""
          b = addresses(n, box)
          # mv-address and the bounding boxes have one row per address, so the page needs no DISTINCT
          # and the total counts rows.
          write(f"addresses-query-{sfx}", f"addresses-query, {w}{where}: a page of G-NAF addresses" + (", best score first." if n else "."),
                "SELECT ?iri ?fid ?score", b, ORDER[bool(n)] + " LIMIT 0001")
          write(f"addresses-count-{sfx}", f"addresses-query's total, {w}{where}.", "SELECT (COUNT(*) AS ?total)", b, "")
        for area in (False, True):
          sfx = f"{n}-area" if area else f"{n}"
          where = ", in an SA2" if area else ""
          b = documents(n, area=area)
          either = " Either word matches, as with Lucene's default operator OR, and a document scores the sum." if n == 2 else ""
          write(f"documents-query-{sfx}", f"documents-query, {w}{where}: a page of documents, best score first.{either}",
                "SELECT ?iri (SUM(?score) AS ?rank)", b, " GROUP BY ?iri ORDER BY DESC(?rank) ?iri LIMIT 0001")
          write(f"documents-count-{sfx}", f"documents-query's total, {w}{where}.{either}", "SELECT (COUNT(DISTINCT ?iri) AS ?total)", b, "")
          write(f"documents-facet-{sfx}", f"documents-facet, {w}{where}: documents per type.{either}",
                "SELECT ?value (COUNT(DISTINCT ?iri) AS ?count)", documents(n, facet=True, area=area), " GROUP BY ?value")
    (OUT / "area-seifa-deciles.rq").write_text(SEIFA)
    (OUT / "pattern-export-rdf.rq").write_text(EXPORT)
    (OUT / "pattern-export-rdf-geometry.rq").write_text(EXPORT_GEOMETRY)
    (OUT / "study-area-of-source.rq").write_text(STUDY_AREA)
    b = features(0, True)
    write("features-fids", "features-fids: the fids of the features in a box.", "SELECT DISTINCT ?fid", b, " LIMIT 0001")
    (OUT / "descriptions.json").write_text(json.dumps(dict(sorted(DESCRIPTIONS.items())), indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
