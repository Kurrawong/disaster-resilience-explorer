"""The benchmark's tasks, cases and clients.

A case is a search form state, the same for every system. A client turns a (task, case) into
steps: stored queries with arguments. Fuseki runs the published `asgs-pattern` tools unchanged,
with the values the Area Brief would send (pattern/stacks/web/src/kg.ts). QLever runs the
`asgs-bench` queries of qlever_queries.py; qlever-plain runs the same shapes without views.

Form fields: words (Area Brief query words: each a prefix "braid*", AND-ed), layer, entityType,
changeLabel, ancestor, ancSte (lists, OR within), areaMin, areaMax, bbox [minLon, minLat,
maxLon, maxLat]. Documents: words, op ("and", "or", "phrase"), area (level, IRI).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

from sqlib import iri, lit, slot

HERE = Path(__file__).resolve().parent
F = "urn:jena:lucene:field#"
B = "https://example.org/asgs/ed4/"
RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"
PAT = "https://example.org/pattern#"
ASGS = "https://example.org/asgs/def#"
SKOS_BT = "http://www.w3.org/2004/02/skos/core#broaderTransitive"
WKT = "http://www.opengis.net/ont/geosparql#wktLiteral"
XSD = "http://www.w3.org/2001/XMLSchema#"
FEATURE_FIELDS = json.dumps([F + "label", F + "labelPrefix", F + "codePrefix"])
DOC_FIELDS = json.dumps([F + "docTitle", F + "docAbstract", F + "docBody"])
KG = "fuseki/"  # copies of pattern/kg/queries/<tool>.rq in library asgs-bench (sync.py)
PAGE = 50
DOC_PAGE = 10
K2_FACETS = ["layer", "entityType", "changeLabel", "ancSa4"]
W2_FACETS = ["docType", "docSte", "docSa4"]

# Fuseki field name -> QLever dimension term, and how a filter clause on it is written.
DIM = {"layer": iri(PAT + "layer"), "entityType": iri(RDF_TYPE), "changeLabel": iri(ASGS + "changeLabel"),
       "ancestor": iri(SKOS_BT), "ancSte": iri(SKOS_BT),
       **{f"anc{x[0].upper()}{x[1:]}": lit(x) for x in ("ste", "gccsa", "sa4", "sa3", "sa2", "sa1")},
       **{f"cell{r}": iri(PAT + f"cell{r}") for r in (5, 6, 7, 8)},
       "docType": iri(RDF_TYPE), "docSte": lit("ste"), "docSa4": lit("sa4"), "docSa3": lit("sa3"), "docSa2": lit("sa2")}
# A facet value as each store prints it, mapped to one name for comparison.
DIM_NAME = {"https://example.org/pattern#layer": "layer", RDF_TYPE: "entityType", ASGS + "changeLabel": "changeLabel",
            **{f"{PAT}cell{r}": f"cell{r}" for r in (5, 6, 7, 8)}}
CLAUSE_FIELDS = ("layer", "entityType", "changeLabel", "ancestor", "ancSte")


def term(field: str, value: str) -> dict:
    return lit(value) if field in ("layer", "changeLabel") else iri(value)


@dataclass
class Step:
    query: str                    # a query id (Fuseki) or an asgs-bench query name (QLever)
    arguments: list = field(default_factory=list)
    limits: dict = field(default_factory=dict)
    role: str = "page"
    accept: str = "application/sparql-results+json"


# ------------------------------------------------------------------- Fuseki --

def cql(form: dict, extra: list | None = None) -> str | None:
    c = []
    for f_ in CLAUSE_FIELDS:
        v = form.get(f_)
        if v:
            c.append({"op": "=", "args": [{"property": F + f_}, v[0]]} if len(v) == 1
                     else {"op": "in", "args": [{"property": F + f_}, v]})
    if form.get("areaMin") is not None:
        c.append({"op": ">=", "args": [{"property": F + "area"}, form["areaMin"]]})
    if form.get("areaMax") is not None:
        c.append({"op": "<", "args": [{"property": F + "area"}, form["areaMax"]]})
    if form.get("bbox"):
        c.append({"op": "s_intersects", "args": [{"property": F + "location"}, {"bbox": form["bbox"]}]})
    c += extra or []
    return json.dumps(c[0] if len(c) == 1 else {"op": "and", "args": c}) if c else None


def fuseki_values(names: list[str], values: dict) -> dict:
    return slot(names, [[lit(values[n]) if values.get(n) is not None else None for n in names]])


def fuseki_query_text(form: dict) -> str:
    return " AND ".join(form.get("words") or []) or "*"


def doc_query_text(form: dict) -> str:
    w = form["words"]
    op = form.get("op", "and")
    if op == "phrase":
        return '"' + " ".join(w) + '"'
    return f" {op.upper()} ".join(w)


SEARCH = ["index", "fields", "query", "filter", "sort", "limit", "offset", "after"]
FACET = ["index", "fields", "query", "facets", "filter", "maxValues"]
DRILLDOWN = ["fields", "query", "facets", "filter", "maxValues"]
DOCQ = ["index", "fields", "query", "filter", "sort", "limit", "offset"]


def fuseki_steps(task: str, form: dict) -> list[Step]:
    t = task
    if t == "K1":
        return [Step(KG + "features-query", [fuseki_values(SEARCH, {
            "fields": FEATURE_FIELDS, "query": fuseki_query_text(form), "filter": cql(form),
            "sort": json.dumps({"field": F + "code"}), "limit": PAGE})])]
    if t in ("K2", "K6"):
        return [Step(KG + "facet", [fuseki_values(FACET, {
            "index": "reference", "fields": FEATURE_FIELDS, "query": fuseki_query_text(form), "filter": cql(form),
            "facets": json.dumps([F + x for x in form.get("facets", K2_FACETS)])})], role="facets")]
    if t == "K3":
        return [Step(KG + "features-fids", [fuseki_values(["fields", "query", "filter", "limit"], {
            "fields": FEATURE_FIELDS, "query": "*", "filter": cql(form), "limit": form["budget"]})], role="fids")]
    if t in ("K4", "K5"):
        return [Step(KG + "features-facet-drilldown", [fuseki_values(DRILLDOWN, {
            "fields": FEATURE_FIELDS, "query": fuseki_query_text(form), "filter": cql(form),
            "facets": json.dumps([F + form["count"]])})], role="counts")]
    if t == "K7":
        f = cql({"layer": [form["layer"]]}, [{"op": "=", "args": [{"property": F + "fid"}, form["fid"]]}])
        return [Step(KG + "pattern-feature", [slot(["filter"], [[lit(f)]])], role="detail")]
    if t == "K8":
        return [Step(KG + "pattern-export-rdf", [slot(["iris"], [[iri(form["iri"])]])], role="export",
                     accept="application/n-triples")]
    if t in ("W1", "W3", "W5"):
        area = form.get("area")
        filt = None
        if area:
            fld = {"ste": "docSte", "sa4": "docSa4", "sa3": "docSa3", "sa2": "docSa2"}[area[0]]
            filt = json.dumps({"op": "=", "args": [{"property": F + fld}, area[1]]})
        return [Step(KG + "documents-query", [fuseki_values(DOCQ, {
            "fields": DOC_FIELDS, "query": doc_query_text(form), "filter": filt, "limit": DOC_PAGE})])]
    if t == "W2":
        return [Step(KG + "facet", [fuseki_values(FACET, {
            "index": "instance", "fields": DOC_FIELDS, "query": doc_query_text(form),
            "facets": json.dumps([F + x for x in W2_FACETS])})], role="facets")]
    if t == "W4":
        return [Step(KG + "documents-item-fids", [slot(["item"], [[iri(form["item"])]])], role="fids")]
    raise KeyError(task)


# ------------------------------------------------------------------- QLever --

def shape(form: dict, drop: str | None = None) -> tuple[int, int, int, int]:
    clauses = [f_ for f_ in CLAUSE_FIELDS if form.get(f_) and f_ != drop]
    area = form.get("areaMin") is not None or form.get("areaMax") is not None
    return (len(form.get("words") or []), len(clauses), int(area), int(bool(form.get("bbox"))))


def qlever_args(form: dict, drop: str | None = None, mode: str = "views") -> list[dict]:
    args = []
    for i, w in enumerate(form.get("words") or [], 1):
        args.append(slot([f"000w{i}"], [[lit(w.lower())]]))
    i = 0
    for f_ in CLAUSE_FIELDS:
        if form.get(f_) and f_ != drop:
            i += 1
            args.append(slot([f"c{i}p", f"c{i}v"], [[DIM[f_] if f_ != "ancSte" else iri(SKOS_BT), term(f_, v)]
                                                    for v in form[f_]]))
    if form.get("areaMin") is not None or form.get("areaMax") is not None:
        args.append(slot(["amin", "amax"], [[lit(float(form.get("areaMin") if form.get("areaMin") is not None else -1.0)),
                                             lit(float(form.get("areaMax") if form.get("areaMax") is not None else 1e15))]]))
    if form.get("bbox"):
        args.append(box_slot(form["bbox"]))
        if mode == "views" and form.get("layer") and drop != "layer":
            args.append(slot(["vlayer"], [[lit(x)] for x in form["layer"]]))
    return args


def box_slot(b: list[float]) -> dict:
    x0, y0, x1, y1 = b
    wkt = f"POLYGON(({x0} {y0}, {x1} {y0}, {x1} {y1}, {x0} {y1}, {x0} {y0}))"
    return slot(["bx0", "by0", "bx1", "by1", "box"], [[lit(float(x0)), lit(float(y0)), lit(float(x1)), lit(float(y1)),
                                                       lit(wkt, WKT)]])


def key(s) -> str:
    return "w{}c{}a{}b{}".format(*s)


def dims(names: list[str]) -> dict:
    return slot(["dim"], [[DIM[n]] for n in names])


def qlever_steps(task: str, form: dict, mode: str) -> list[Step]:
    t = task
    if t == "K1":
        k = key(shape(form))
        return [Step(f"page/{mode}/{k}", qlever_args(form, mode=mode), {"1": PAGE}),
                Step(f"count/{mode}/{k}", qlever_args(form, mode=mode), role="total")]
    if t == "K2":
        facets = form.get("facets", K2_FACETS)
        selected = [f_ for f_ in facets if form.get(f_)]
        rest = [f_ for f_ in facets if f_ not in selected]
        steps = [Step(f"facets/{mode}/{key(shape(form))}", qlever_args(form, mode=mode) + [dims(rest)], role="facets")] if rest else []
        for f_ in selected:  # sideways: each selected facet counted without its own clause
            steps.append(Step(f"facets/{mode}/{key(shape(form, f_))}", qlever_args(form, f_, mode) + [dims([f_])],
                              role=f"sideways:{f_}"))
        return steps
    if t == "K6":
        return [Step(f"agg/{mode}/all", [dims(form.get("facets", K2_FACETS))], role="facets")]
    if t == "K3":
        return [Step(f"fids/{mode}/viewport", [slot(["layer"], [[lit(form["layer"][0])]]), box_slot(form["bbox"])],
                     {"1": form["budget"]}, role="fids")]
    if t in ("K4", "K5"):
        return [Step(f"facets/{mode}/{key(shape(form))}", qlever_args(form, mode=mode) + [dims([form["count"]])], role="counts")]
    if t == "K7":
        return [Step("control/feature", [slot(["layer", "fidv"], [[lit(form["layer"]), lit(form["fid"])]])], role="detail")]
    if t == "K8":
        return [Step("control/export", [slot(["iris"], [[iri(form["iri"])]])], role="export", accept="application/n-triples")]
    if t in ("W1", "W3", "W5"):
        op = form.get("op", "and")
        if op == "phrase":
            return []  # no phrase search in QLever's text index (no positions)
        w = form["words"]
        args = [slot([f"000w{i}"], [[lit(x.lower())]]) for i, x in enumerate(w, 1)]
        c = 0
        if form.get("area"):
            c = 1
            args.append(slot(["c1p", "c1v"], [[lit(form["area"][0]), iri(form["area"][1])]]))
        k = f"{op}{len(w)}c{c}"
        return [Step(f"dpage/views/{k}", args, {"1": DOC_PAGE}), Step(f"dcount/views/{k}", args, role="total")]
    if t == "W2":
        w = form["words"]
        args = [slot([f"000w{i}"], [[lit(x.lower())]]) for i, x in enumerate(w, 1)]
        return [Step(f"dfacets/views/and{len(w)}c0", args + [dims(W2_FACETS)], role="facets")]
    if t == "W4":
        return [Step("control/item-fids", [slot(["item"], [[iri(form["item"])]])], role="fids")]
    raise KeyError(task)


SYSTEMS = {
    "fuseki": {"backend": "urn:asgs-pattern:backend:fuseki", "proxy": "asgs-bench fuseki-proxy", "steps": fuseki_steps},
    "qlever": {"backend": "asgs-bench qlever", "proxy": "asgs-bench qlever-proxy",
               "steps": lambda t, f: qlever_steps(t, f, "views")},
    "qlever-plain": {"backend": "asgs-bench qlever", "proxy": "asgs-bench qlever-proxy",
                     "steps": lambda t, f: qlever_steps(t, f, "plain")},
}
# The answers run uses "backend" (direct); the timed loads use "proxy", the nginx proxy of
# proxy/nginx.conf in front of both stores.
# qlever-plain differs from qlever only where views are read.
PLAIN_TASKS = ("K1", "K2", "K3", "K4", "K5", "K6")
