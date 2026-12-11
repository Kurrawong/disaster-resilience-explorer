"""Write pattern/kg/qlever/queries/: the QLever queries that answer the app's search and facet
calls, which Fuseki answers with its Lucene property functions (luc:query, luc:facet).

Each query is fixed text with sqlib parameters. A Lucene query string becomes 0, 1 or 2 search
words, each a sqlib constant parameter (?000w1, ?000w2), because QLever's text search needs a
literal there; so each call shape has one query per word count. A CQL2 filter becomes VALUES
parameters (layer, fid, anc, ste, type, area) and a box. For addresses, which are points, the box
and the features' bounding boxes are tested against four numbers (x0 y0 x1 y1); the queries
with a box are separate files (-box), so a query without one has no box filter to skip. Fuseki's answer carries the total; a
QLever query cannot return a page and its total, so each page query has a count query beside it.

Run: python3 gen.py   (writes queries/*.rq)
"""

from pathlib import Path

OUT = Path(__file__).parent / "queries"
HEAD = """PREFIX pat: <https://example.org/pattern#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX ts: <https://qlever.cs.uni-freiburg.de/textSearch/>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
"""
WORDS = {0: "no", 1: "1", 2: "2"}


def word_params(n: int) -> str:
    return "".join(f"  VALUES ?000w{i} {{ UNDEF }}\n" for i in range(1, n + 1))


def text(marker: str, n: int, any_word: bool = False) -> str:
    """The text search: every word in one record of the marker's kind, or (any_word) either word."""
    if n == 0:
        return "  BIND (0 AS ?score)\n"
    one = lambda ws: (f'SERVICE ts: {{ ?t ts:contains [ ts:word "{marker}" ] ; '
                      + " ; ".join(f"ts:contains [ ts:word ?000w{i} ]" for i in ws)
                      + " ; ts:contains [ ts:entity ?iri ; ts:score ?score ] }")
    if any_word and n == 2:
        return ("  # Lucene's default operator is OR: a document matches either word, and scores the sum.\n"
                f"  {{ {one([1])} }}\n  UNION\n  {{ {one([2])} }}\n")
    return f"  {one(range(1, n + 1))}\n"


FEATURE_VIEW = ("  SERVICE view:mv-feature { [ view:column-iri ?iri ; view:column-layer ?layer ; view:column-fid ?fid ; "
                "view:column-code ?code ; view:column-minX ?minX ; view:column-minY ?minY ; view:column-maxX ?maxX ; "
                "view:column-maxY ?maxY ] }\n"
                "  FILTER (!BOUND(?anc) || EXISTS { SERVICE view:mv-feature-anc { [ view:column-anc ?anc ; view:column-iri ?iri ] } })\n")
# The box test is on bounding boxes. QLever's exact test (geof:sfIntersects) took 5.6 to 6.7 s for
# each new box on the ACT slice, because it intersects every polygon in the index with the box;
# the bounding-box test takes 1 to 4 ms and keeps up to 0.5 % more features than Fuseki's.
FEATURE_BOX = "  FILTER (?maxX >= ?x0 && ?minX <= ?x1 && ?maxY >= ?y0 && ?minY <= ?y1)\n"


# Fuseki's luc:facet counts sideways: the counts for a field ignore the filter on that field, so
# the layer facet lists every layer the other conditions allow. The facet queries do the same for
# layer and ancSte, the two faceted fields a filter can name.
FEATURE_FACET_VIEW = (FEATURE_VIEW.replace("view:column-layer ?layer", "view:column-layer ?flayer")
                      .replace("FILTER (!BOUND(?anc) || ", "FILTER (!BOUND(?anc) || ?field = skos:broaderTransitive || ")
                      + "  FILTER (!BOUND(?layer) || ?field = pat:layer || ?flayer = ?layer)\n"
                      + "  SERVICE view:mv-feature-facet { [ view:column-iri ?iri ; view:column-field ?field ; view:column-value ?value ] }\n")


def features(n: int, box: bool, facet: bool = False) -> str:
    p = word_params(n) + "  VALUES ?layer { UNDEF }\n  VALUES ?fid { UNDEF }\n  VALUES ?anc { UNDEF }\n"
    if box:
        p += "  VALUES (?x0 ?y0 ?x1 ?y1) { (UNDEF UNDEF UNDEF UNDEF) }\n"
    return p + text("_feature_", n) + (FEATURE_FACET_VIEW if facet else FEATURE_VIEW) + (FEATURE_BOX if box else "")


ADDRESS_VIEW = ("  SERVICE view:mv-address { [ view:column-iri ?iri ; view:column-fid ?fid ; view:column-ste ?ste ; "
                "view:column-lon ?lon ; view:column-lat ?lat ] }\n"
                "  FILTER (!BOUND(?x0) || (?lon >= ?x0 && ?lon <= ?x1 && ?lat >= ?y0 && ?lat <= ?y1))\n")


def addresses(n: int) -> str:
    return (word_params(n) + "  VALUES ?ste { UNDEF }\n  VALUES (?x0 ?y0 ?x1 ?y1) { (UNDEF UNDEF UNDEF UNDEF) }\n"
            + text("_address_", n) + ADDRESS_VIEW)


DOC_VIEW = ("  SERVICE view:mv-doc { [ view:column-iri ?iri ; view:column-type ?type ] }\n"
            "  FILTER (!BOUND(?area) || EXISTS { SERVICE view:mv-doc-area { [ view:column-area ?area ; view:column-iri ?iri ] } })\n")


def documents(n: int, facet: bool = False) -> str:
    view = DOC_VIEW
    if facet:
        # Sideways, as in features: the type facet ignores the type filter, so ?type is unused.
        view = DOC_VIEW.replace("view:column-type ?type", "view:column-type ?value")
    return word_params(n) + "  VALUES ?type { UNDEF }\n  VALUES ?area { UNDEF }\n" + text("_doc_", n, any_word=True) + view


# A stored query of pattern/kg/queries that QLever answers faster through a view. It takes the same
# parameters as the original, so the app's call runs unchanged.
SEIFA = """PREFIX qb: <http://purl.org/linked-data/cube#>
PREFIX stat: <https://example.org/asgs/stat/def#>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
# area-seifa-deciles, with each SA1's SEIFA deciles (those of its SA2) from the view mv-sa1-seifa.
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


def write(name: str, comment: str, select: str, body: str, tail: str) -> None:
    (OUT / f"{name}.rq").write_text(f"{HEAD}# {comment}\n{select} WHERE {{\n{body}}}{tail}\n")


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for f in OUT.glob("*.rq"):
        f.unlink()
    for n in (0, 1, 2):
        w = f"{WORDS[n]} search words"
        for box in (False, True):
            sfx = f"{n}-box" if box else f"{n}"
            where = ", in a box" if box else ""
            b = features(n, box)
            write(f"features-query-{sfx}", f"features-query, {w}{where}: a page of features, best score first.",
                  "SELECT DISTINCT ?iri ?layer ?fid ?code ?score", b, " ORDER BY DESC(?score) ?iri LIMIT 0001")
            write(f"features-count-{sfx}", f"features-query's total, {w}{where}.", "SELECT (COUNT(DISTINCT ?iri) AS ?total)", b, "")
            write(f"features-facet-{sfx}", f"features-facet, {w}{where}: features per value of layer (pat:layer), entityType\n"
                  "# (rdf:type), changeLabel (asgs:changeLabel) and ancSte (skos:broaderTransitive).",
                  "SELECT ?field ?value (COUNT(DISTINCT ?iri) AS ?count)", features(n, box, facet=True),
                  " GROUP BY ?field ?value")
        b = addresses(n)
        write(f"addresses-query-{n}", f"addresses-query, {w}: a page of G-NAF addresses, best score first.",
              "SELECT DISTINCT ?iri ?fid ?score", b, " ORDER BY DESC(?score) ?iri LIMIT 0001")
        write(f"addresses-count-{n}", f"addresses-query's total, {w}.", "SELECT (COUNT(DISTINCT ?iri) AS ?total)", b, "")
        b = documents(n)
        write(f"documents-query-{n}", f"documents-query, {w}: a page of documents, best score first.",
              "SELECT ?iri (SUM(?score) AS ?rank)", b, " GROUP BY ?iri ORDER BY DESC(?rank) ?iri LIMIT 0001")
        write(f"documents-count-{n}", f"documents-query's total, {w}.", "SELECT (COUNT(DISTINCT ?iri) AS ?total)", b, "")
        write(f"documents-facet-{n}", f"documents-facet, {w}: documents per type.",
              "SELECT ?value (COUNT(DISTINCT ?iri) AS ?count)", documents(n, facet=True), " GROUP BY ?value")
    (OUT / "area-seifa-deciles.rq").write_text(SEIFA)
    b = features(0, True)
    write("features-fids", "features-fids: the fids of the features in a box.", "SELECT DISTINCT ?fid", b, " LIMIT 0001")


if __name__ == "__main__":
    main()
