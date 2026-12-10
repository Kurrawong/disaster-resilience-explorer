"""The QLever materialized views of the benchmark, and their build.

A view is written from a running server with `cmd=write-materialized-view` and is sorted by its
columns in order. A view may hold only terms already in the index, or numbers, so every
dimension is named by an existing IRI or by a layer literal ("ste", "sa2", which pat:layer
already holds). Readers name a view with `SERVICE view:<name> { [ view:column-<c> ?c ; ... ] }`;
automatic rewriting is off (serve.sh). A reader must not join an OPTIONAL to a view scan:
QLever evaluates it as an inner join (ts-benchmarking stores/qlever/views.py).

Each value set mirrors a field of the Fuseki index in pattern/kg/config.ttl, including its
sh:pattern on the IRI, so both stores count the same values:

| dimension ?p              | value ?v                    | Fuseki field                |
|---------------------------|-----------------------------|-----------------------------|
| pat:layer                 | layer literal               | layer                       |
| rdf:type                  | class                       | entityType                  |
| asgs:changeLabel          | change label                | changeLabel                 |
| geo:sfWithin              | parent in the main structure| parent                      |
| skos:broaderTransitive    | any ancestor                | ancestor                    |
| "ste", "gccsa", "sa4" ... | the ancestor at that level  | ancSte ... ancSa1           |
| pat:cell5 ... pat:cell8   | cell                        | cell5 ... cell8             |

Usage: python3 views.py create | names | show [name]     (QLEVER, default http://127.0.0.1:7111/)
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.parse
import urllib.request

ENDPOINT = os.environ.get("QLEVER", "http://127.0.0.1:7111/")
TOKEN = "asgs_bench_local"
PREFIXES = """PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX geo: <http://www.opengis.net/ont/geosparql#>
PREFIX dcterms: <http://purl.org/dc/terms/>
PREFIX asgs: <https://example.org/asgs/def#>
PREFIX pat: <https://example.org/pattern#>
PREFIX txt: <https://example.org/asgs/text/def#>
PREFIX plc: <https://example.org/asgs/places/def#>
PREFIX view: <https://qlever.cs.uni-freiburg.de/materializedView/>
"""

LEVELS = ("ste", "gccsa", "sa4", "sa3", "sa2", "sa1")
LEVEL_RE = "/(" + "|".join(LEVELS) + ")/"

FEATURE_PAIRS = f"""{{ ?s pat:layer ?v BIND(pat:layer AS ?p) }}
  UNION {{ ?s pat:layer ?_l . ?s rdf:type ?v BIND(rdf:type AS ?p) }}
  UNION {{ ?s pat:layer ?_l . ?s asgs:changeLabel ?v BIND(asgs:changeLabel AS ?p) }}
  UNION {{ ?s pat:layer ?_l . ?s geo:sfWithin ?v
           FILTER(REGEX(STR(?v), "/ed4/(sa1|sa2|sa3|sa4|gccsa|ste|aus)/")) BIND(geo:sfWithin AS ?p) }}
  UNION {{ ?s pat:layer ?_l . ?s skos:broaderTransitive ?v BIND(skos:broaderTransitive AS ?p) }}
  UNION {{ ?s pat:layer ?_l . ?s skos:broaderTransitive ?v . ?v pat:layer ?p
           FILTER(?p IN ({", ".join(f'"{x}"' for x in LEVELS)}) && CONTAINS(STR(?v), CONCAT("/", ?p, "/"))) }}
  UNION {{ ?s pat:cell5 ?v BIND(pat:cell5 AS ?p) }}
  UNION {{ ?s pat:cell6 ?v BIND(pat:cell6 AS ?p) }}
  UNION {{ ?s pat:cell7 ?v BIND(pat:cell7 AS ?p) }}
  UNION {{ ?s pat:cell8 ?v BIND(pat:cell8 AS ?p) }}"""

# The documents index's fields (config.ttl :ArticleShape, :HeritagePlaceShape,
# :DisasterEventShape): docType, docRegion, and docSte, docSa4, docSa3, docSa2 by IRI pattern.
DOC = "VALUES ?_dt { txt:WikipediaArticle plc:HeritagePlace plc:DisasterEvent } ?s a ?_dt ."
DOC_PAIRS = f"""{{ {DOC} ?s rdf:type ?v BIND(rdf:type AS ?p) }}
  UNION {{ {DOC} ?s dcterms:spatial ?v BIND(dcterms:spatial AS ?p) }}
  UNION {{ ?s a txt:WikipediaArticle . ?s dcterms:spatial/geo:sfWithin ?v
           FILTER(CONTAINS(STR(?v), "/ste/")) BIND("ste" AS ?p) }}
  UNION {{ ?s a txt:WikipediaArticle . ?s dcterms:spatial/asgs:overlaps ?v . ?v pat:layer ?p
           FILTER(?p IN ("sa4", "sa3", "sa2") && CONTAINS(STR(?v), CONCAT("/", ?p, "/"))) }}
  UNION {{ VALUES ?_pt {{ plc:HeritagePlace plc:DisasterEvent }} ?s a ?_pt .
           ?s dcterms:spatial ?v FILTER(CONTAINS(STR(?v), "/ste/")) BIND("ste" AS ?p) }}
  UNION {{ VALUES ?_pt {{ plc:HeritagePlace plc:DisasterEvent }} ?s a ?_pt .
           ?s dcterms:spatial/skos:broaderTransitive ?v . ?v pat:layer ?p
           FILTER(?p IN ("ste", "sa4", "sa3", "sa2") && CONTAINS(STR(?v), CONCAT("/", ?p, "/"))) }}"""


def distinct(pairs: str, cols: str) -> str:
    return f"SELECT {cols} WHERE {{ {{ SELECT DISTINCT ?s ?p ?v WHERE {{ {pairs} }} }} }}"


VIEWS: dict[str, dict] = {
    "mv-feature-facets": {"columns": ["s", "p", "v"], "query": distinct(FEATURE_PAIRS, "?s ?p ?v"),
                          "why": "facet, cell and area counts over a set of features: join on ?s"},
    "mv-feature-values": {"columns": ["p", "v", "s"], "query": distinct(FEATURE_PAIRS, "?p ?v ?s"),
                          "why": "the features with one value: a prefix scan on (dimension, value)"},
    "mv-feature-agg": {"columns": ["p", "v", "n"],
                       "query": f"SELECT ?p ?v (COUNT(?s) AS ?n) WHERE {{ {{ SELECT DISTINCT ?s ?p ?v WHERE {{ {FEATURE_PAIRS} }} }} }} GROUP BY ?p ?v",
                       "why": "the filters panel with no filter"},
    "mv-viewport": {"columns": ["layer", "fid", "minLon", "minLat", "maxLon", "maxLat", "s", "w"],
                    "query": """SELECT ?layer ?fid ?minLon ?minLat ?maxLon ?maxLat ?s ?w WHERE {
  ?s pat:layer ?layer ; pat:fid ?fid ; pat:minLon ?minLon ; pat:minLat ?minLat ;
     pat:maxLon ?maxLon ; pat:maxLat ?maxLat ; geo:hasDefaultGeometry/geo:asWKT ?w .
}""",
                    "why": "viewport fids: a scan of one layer in fid order, the stored bbox, then the geometry"},
    "mv-document-facets": {"columns": ["s", "p", "v"], "query": distinct(DOC_PAIRS, "?s ?p ?v"),
                           "why": "facet counts over a set of text items"},
    "mv-document-values": {"columns": ["p", "v", "s"], "query": distinct(DOC_PAIRS, "?p ?v ?s"),
                           "why": "the text items in one area: a prefix scan"},
}


def post(params: dict, accept: str = "application/json", timeout: float = 3700) -> dict:
    req = urllib.request.Request(ENDPOINT, data=urllib.parse.urlencode(params).encode(), headers={"Accept": accept})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def create(names: list[str]) -> int:
    failed = 0
    for name in names:
        t = time.monotonic()
        try:
            post({"cmd": "delete-materialized-view", "view-name": name, "access-token": TOKEN}, timeout=600)
        except Exception:
            pass
        result = post({"cmd": "write-materialized-view", "view-name": name, "access-token": TOKEN,
                       "timeout": "3600s", "query": PREFIXES + VIEWS[name]["query"]})
        ok = isinstance(result, dict) and result.get("materialized-view-written") == name
        failed += not ok
        print(f"{name}: {'ok' if ok else result} in {time.monotonic() - t:.1f} s", flush=True)
    return 1 if failed else 0


def main() -> int:
    cmd = sys.argv[1] if len(sys.argv) > 1 else "names"
    names = sys.argv[2:] or list(VIEWS)
    if cmd == "names":
        print(" ".join(VIEWS))
    elif cmd == "show":
        for n in names:
            print(f"# {n}: {VIEWS[n]['why']}\n{PREFIXES}{VIEWS[n]['query']}\n")
    elif cmd == "create":
        return create(names)
    return 0


if __name__ == "__main__":
    sys.exit(main())
