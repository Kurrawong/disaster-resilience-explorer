"""The index-layout benchmark: the Area Brief's refresh on three layouts of the Lucene indexes.

    python3 run.py sync               save the stored queries in sqlib library asgs-layout-bench
    python3 run.py check a|b|c        run every case once and write results/answers-<layout>.json
    python3 run.py compare [X Y]      compare the answers of two layouts (default a and b)
    python3 run.py time a|b|c ROUND   time every case and plan, warm; write results/times-<layout>-<round>.json
    python3 run.py report            print the table of results/summary.json

README.md in this directory describes the layouts and the plans. The calls copy what
pattern/stacks/web/src/main.ts (refresh, refreshHits) and kg.ts send. Every query is a sqlib stored
query, run by id with arguments, on backend idx-bench (container idx-bench-fuseki, fuseki.sh).
"""

from __future__ import annotations

import gzip
import json
import os
import random
import re
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import sqlib as sq  # noqa: E402

HERE = Path(__file__).resolve().parent
QUERIES = HERE.parent.parent / "kg" / "queries"
# RESULTS=results/<run> keeps a later run apart from the 14 December one.
RESULTS = Path(os.environ["RESULTS"]).resolve() if os.environ.get("RESULTS") else HERE / "results"
LIBRARY = "asgs-layout-bench"
BACKEND = "idx-bench"
ENDPOINT = "http://idx-bench-fuseki:3030/pattern/sparql"

F = "urn:jena:lucene:field#"
TXT, PLC = "https://example.org/asgs/text/def#", "https://example.org/asgs/places/def#"
ARTICLE, HERITAGE, EVENT = TXT + "WikipediaArticle", PLC + "HeritagePlace", PLC + "DisasterEvent"
TEXT_TYPES = [ARTICLE, HERITAGE, EVENT]
CLASSIFICATION = "https://example.org/asgs/stat/def#ClassificationItem"
ADDRESS = "https://example.org/asgs/gnaf/def#Address"
RESULT_LAYERS = ["aus", "ste", "gccsa", "sa4", "sa3", "sa2", "sa1", "sal", "lga"]
PAGE, BUDGET = 40, 20000
AUSTRALIA = (112, -44.5, 154.5, -9.5)

# Each tool and the index it reads in each layout, by the tool's family (the first word of its name).
# In layout A text and classification items share "documents"; in layouts B and C classification
# items are in "reference", which documents-query-ref reads. pattern/kg/queries holds layout B since
# 14 December 2026, so each layout's texts are made from those files by index name.
TOOLS = ["features-facet", "features-query", "features-fids", "features-facet-drilldown",
         "documents-facet", "documents-query", "addresses-query", "labels"]
INDEX = {
    "a": {"features": "features", "documents": "documents", "addresses": "addresses"},
    "b": {"features": "reference", "documents": "instance", "addresses": "instance"},
    "c": {"features": "reference", "documents": "text", "addresses": "addresses"},
}
DESCRIBE = {"a": "three indexes, features, documents and addresses",
            "b": "two indexes, reference and instance",
            "c": "three indexes, reference (with classification items), text and addresses"}


# ------------------------------------------------------------------ sqlib

class Lib(sq.Sqlib):
    @property
    def library(self) -> str:
        if self._library is None:
            for lib in self.get("/libraries"):
                if lib["name"] == LIBRARY:
                    self._library = lib["id"]
                    break
            else:
                self._library = self.post("/libraries", {
                    "name": LIBRARY,
                    "description": "Three Lucene indexes against two on the ASGS pattern KG "
                                   "(pattern/bench/layout in disaster-resilience-explorer)."})["id"]
        return self._library


def with_index(text: str, index: str) -> str:
    return re.sub(r'(luc:(?:query|facet) \(")\w+"', lambda m: m.group(1) + index + '"', text)


def query_texts() -> dict[str, tuple[str, str]]:
    out = {}
    for layout, names in INDEX.items():
        L = layout.upper()
        for tool in TOOLS:
            text = with_index((QUERIES / f"{tool}.rq").read_text(), names.get(tool.split("-")[0], ""))
            out[f"{layout}-{tool}"] = (text, f"{tool}, layout {L} ({DESCRIBE[layout]}): pattern/kg/queries/{tool}.rq on its index.")
        if layout != "a":
            text = with_index((QUERIES / "documents-query.rq").read_text(), "reference")
            out[f"{layout}-documents-query-ref"] = (text, f"documents-query, layout {L}, on the reference index: classification items.")
    return out


VALUES = re.compile(r"VALUES\s*(\((?:\s*\?\w+)+\s*\)|\?\w+)\s*\{\s*(\((?:\s*UNDEF)+\s*\)|UNDEF)\s*\}")


class Runner:
    def __init__(self):
        self.lib = Lib()
        self.ids = {n: x["id"] for n, x in self.lib.queries().items()}
        self.slots = {n: [v.replace("(", " ").replace(")", " ").split() for v, _ in VALUES.findall(t)]
                      for n, (t, _) in query_texts().items()}
        self.slots = {n: [[x[1:] for x in g] for g in gs] for n, gs in self.slots.items()}
        self.backend = self.lib.backends()[BACKEND]["id"]
        self.pool = ThreadPoolExecutor(max_workers=12)
        self.log: list | None = None

    def call(self, name: str, params: dict) -> list[dict]:
        """Run a stored query with the parameters the page would send; list values become rows."""
        args = []
        for group in self.slots[name]:
            if not any(v in params for v in group):
                continue
            longest = max((len(params[v]) for v in group if isinstance(params.get(v), list)), default=1)
            rows = []
            for i in range(longest):
                row = []
                for v in group:
                    x = params.get(v)
                    if isinstance(x, list):
                        x = x[i] if i < len(x) else None
                    row.append(None if x is None else (sq.iri(x) if v == "iri" else sq.lit(x)))
                rows.append(row)
            args.append(sq.slot(group, rows))
        t0 = time.perf_counter()
        res = self.lib.execute_as(self.ids[name], self.backend, args)
        ms = (time.perf_counter() - t0) * 1000
        if self.log is not None:
            self.log.append((name, ms))
        return [{k: v["value"] for k, v in b.items()} for b in res["results"]["bindings"]]

    def par(self, *fns):
        futs = [self.pool.submit(f) for f in fns]
        return [f.result() for f in futs]


# ------------------------------------------------------------------ the page's parameters (kg.ts)

def eq_or_in(field, values):
    return {"op": "=", "args": [{"property": F + field}, values[0]]} if len(values) == 1 else \
        {"op": "in", "args": [{"property": F + field}, values]}


def bbox_cql(field, b):
    return {"op": "s_intersects", "args": [{"property": F + field}, {"bbox": [round(v, 6) for v in b]}]}


def cql(parts):
    parts = [p for p in parts if p]
    return json.dumps(parts[0] if len(parts) == 1 else {"op": "and", "args": parts}) if parts else None


def is_code(t):
    return bool(re.fullmatch(r"\d+", t.strip()))


def esc(w):
    return re.sub(r'([+\-&|!(){}\[\]^"~*?:\\/])', r"\\\1", w)


def word_term(w, last):
    e = esc(w)
    if last and re.fullmatch(r"[^\W\d_]{4,}", w):
        return f"({e}* OR {e}~1)"
    return f"({e}^4 OR {e}*)" if w.isdigit() else f"{e}*"


def query_text(text):
    t = text.strip()
    if not t:
        return "*"
    if is_code(t):
        return t
    words = [w for w in re.split(r"[\s\-]+", t) if w]
    return " AND ".join(word_term(w, i == len(words) - 1) for i, w in enumerate(words))


def article_query(text):
    t = text.strip()
    if not t or is_code(t):
        return "*"
    e = re.sub(r'([+\-&|!(){}\[\]^~*?:\\/])', r"\\\1", t)
    return e if re.search(r'["\s]$', e) or not re.search(r"\w$", e) else e + "*"


def ranked(q):
    return f"docAll:({q}) AND (docTitle:({q})^3 OR docAbstract:({q}) OR docBody:({q}) OR docAll:({q}))"


def address_query(text):
    split = [w for w in re.split(r"[\s,\-/]+", text.strip()) if w]
    return " AND ".join(word_term(w, i == len(split) - 1) for i, w in enumerate(split)) or "*"


FEATURE_FIELDS = json.dumps([F + "label", F + "labelPrefix", F + "codePrefix"])
DOC_FIELDS = json.dumps([F + "docAll"])
ADDRESS_FIELDS = json.dumps([F + "addrLabel"])


def feature_params(text, layers, bbox, **extra):
    p = {"fields": FEATURE_FIELDS, "query": query_text(text)}
    c = cql([eq_or_in("layer", layers) if layers else None, bbox_cql("location", bbox) if bbox else None])
    if c:
        p["filter"] = c
    return {**p, **extra}


# With nothing to match, "*" is a match-all query, and the fork's luc:facet then costs as much as the
# whole index holds, filter or not. "docAll:*" matches the same text items and costs what they hold.
# The page sends "*" today, so plan a-now keeps it.
EMPTY_DOC = "*"


def doc_params(text, scope, doc_type=None, boost=False, layout="a", **extra):
    q = article_query(text)
    if q == "*":
        q = EMPTY_DOC
    field = {"ste": "docSte", "sa4": "docSa4", "sa3": "docSa3", "sa2": "docSa2"}
    types = [doc_type] if doc_type else (TEXT_TYPES if layout == "b" else None)
    c = cql([eq_or_in(field[scope[0]], scope[1]) if scope else None, eq_or_in("docType", types) if types else None])
    p = {"fields": DOC_FIELDS, "query": ranked(q) if boost and q != "*" else q}
    if c:
        p["filter"] = c
    return {**p, **extra}


def address_params(text, bbox, layout="a", **extra):
    c = cql([bbox_cql("addrLocation", bbox) if bbox else None, eq_or_in("docType", [ADDRESS]) if layout == "b" else None])
    p = {"fields": ADDRESS_FIELDS, "query": address_query(text)}
    if c:
        p["filter"] = c
    return {**p, **extra}


def area(b):
    return max(0, b[2] - b[0]) * max(0, b[3] - b[1])


def everywhere(b):
    if b is None:
        return True
    both = (max(b[0], AUSTRALIA[0]), max(b[1], AUSTRALIA[1]), min(b[2], AUSTRALIA[2]), min(b[3], AUSTRALIA[3]))
    return area(both) >= 0.9 * area(AUSTRALIA)


def auto_level(z):
    return "sa4" if z < 4.5 else "sa3" if z < 6 else "sa2" if z < 9 else "sa1" if z < 11 else "mb"


def cell_res(z):
    return 5 if z < 6 else 6 if z < 8 else 7 if z < 10 else 8


# ------------------------------------------------------------------ the three plans

def refresh(r: Runner, case: dict, plan: str) -> dict:
    """One refresh of the Area Brief: the list (counts, facets, first page) and the map's hits.

    plan "a-now": layout A, the calls in the order the page makes them today.
    plan "a-fix": layout A, with the order fixes that need no new layout: the text scope step reads
      no labels, the State counts run beside the type counts, and the map starts with the list.
    plan "b-sep": layout B with the calls of "a-fix", each on the index that now holds its items.
    plan "b": as "b-sep", but one facet call on the instance index counts every text type and the
      addresses, so the address count needs no call of its own.
    """
    global EMPTY_DOC
    EMPTY_DOC = "*" if plan == "a-now" else "docAll:*"
    L = plan[0]
    n = lambda tool: f"{L}-{tool}"  # noqa: E731
    text, view, z, lst = case["text"], case["bbox"], case["zoom"], case["list"]
    box = None if case["scope"] == "all" else view
    out: dict = {}

    def labels(rows):
        iris = [x["iri"] for x in rows if x.get("iri")]
        return r.call(n("labels"), {"iri": iris}) if iris else []

    def facets():
        out["facets"] = r.call(n("features-facet"), feature_params(
            text, RESULT_LAYERS, box, facets=json.dumps([F + x for x in ["layer", "entityType", "changeLabel", "ancSte"]])))

    def page():
        rows = r.call(n("features-query"), feature_params(text, RESULT_LAYERS, box, limit=str(PAGE), after="*"))
        labels(rows)
        out["page"] = [(x.get("iri"), x.get("total")) for x in rows]

    def scope():
        if everywhere(box):
            return None
        with_labels = plan == "a-now"
        rows = r.call(n("features-query"), feature_params("", ["sa2"], box, limit="150", after="*"))
        if with_labels:
            labels(rows)
        total = int(rows[0]["total"]) if rows else 0
        if total <= 150:
            return ("sa2", [x["iri"] for x in rows if x.get("iri")])
        rows = r.call(n("features-query"), feature_params("", ["sa4"], box, limit="120", after="*"))
        if with_labels:
            labels(rows)
        return ("sa4", [x["iri"] for x in rows if x.get("iri")])

    def item_counts(sc):
        rows = r.call(n("documents-facet"), doc_params(text, sc, layout=L, facets=json.dumps([F + "docType"])))
        out["types"] = {x["value"]: int(x["count"]) for x in rows if x["field"].endswith("docType") and x["value"] in TEXT_TYPES}

    def articles(sc):
        rows = r.call(n("documents-query"), doc_params(text, sc, ARTICLE, True, L, limit=str(PAGE)))
        labels(rows)
        out["articles"] = [(x.get("iri"), x.get("total")) for x in rows]

    def states(sc):
        rows = r.call(n("documents-facet"), doc_params(text, sc, ARTICLE, False, L, facets=json.dumps([F + "docSte"])))
        out["states"] = {x["value"]: int(x["count"]) for x in rows if x["field"].endswith("docSte")}

    def matching():
        if not text.strip() or not re.search(r"[^\d\s]", text):
            return
        tool = f"{L}-documents-query-ref" if L != "a" else "a-documents-query"
        rows = r.call(tool, doc_params(text, None, CLASSIFICATION, True, L, limit="40"))
        out["matching"] = sorted(x["iri"] for x in rows if x.get("iri"))

    def address_count():
        rows = r.call(n("addresses-query"), address_params(text, box, L, limit="1"))
        out["addresses"] = int(rows[0]["total"]) if rows else 0

    def instance_counts(sc):
        """Layout B: text types and addresses counted in one facet call on the instance index."""
        aq, dq = address_query(text), article_query(text)
        doc_side = cql([eq_or_in("docType", TEXT_TYPES),
                        eq_or_in({"ste": "docSte", "sa4": "docSa4", "sa3": "docSa3", "sa2": "docSa2"}[sc[0]], sc[1]) if sc else None])
        addr_side = cql([eq_or_in("docType", [ADDRESS]), bbox_cql("addrLocation", box) if box else None])
        if aq != "*" and dq == "*":
            # A code: text items are not matched by words but addresses are, which one query string
            # cannot say. Two calls, as in layout A, on the instance index.
            r.par(lambda: item_counts(sc), address_count)
            return
        if aq == "*":
            # Nothing typed: a match-all facet costs the whole index, so two calls, as in b-sep.
            r.par(lambda: item_counts(sc), address_count)
            return
        query = f"(docAll:({dq}) OR addrLabel:({aq}))"
        p = {"fields": json.dumps([F + "docAll", F + "addrLabel"]), "query": query,
             "facets": json.dumps([F + "docType"]),
             "filter": json.dumps({"op": "or", "args": [json.loads(doc_side), json.loads(addr_side)]})}
        rows = r.call("b-documents-facet", p)
        got = {x["value"]: int(x["count"]) for x in rows if x["field"].endswith("docType")}
        out["types"] = {k: v for k, v in got.items() if k in TEXT_TYPES}
        out["addresses"] = got.get(ADDRESS, 0)

    def text_side():
        sc = scope()
        jobs = []
        if plan == "b":
            jobs.append(lambda: instance_counts(sc))
        else:
            jobs.append(lambda: item_counts(sc))
        if lst == "articles":
            jobs.append(lambda: articles(sc))
            if plan != "a-now":
                jobs.append(lambda: states(sc))
        r.par(*jobs)
        return sc

    def map_hits():
        if not text.strip():
            return
        layer = auto_level(z)
        fp = feature_params(text, [layer], view)
        rows = r.call(n("features-query"), {**fp, "limit": "1", "after": "*"})
        total = int(rows[0]["total"]) if rows else 0
        if total and total <= BUDGET:
            out["fids"] = r.call(n("features-fids"), {**fp, "limit": str(BUDGET)})
            out["fids"] = len(out["fids"])
        elif total:
            out["cells"] = len(r.call(n("features-facet-drilldown"), {**fp, "facets": json.dumps([F + f"cell{cell_res(z)}"])}))

    t0 = time.perf_counter()
    list_jobs = [facets, page, text_side, matching] + ([] if plan == "b" else [address_count])
    if plan == "a-now":
        sc = r.par(*list_jobs)[2]
        if lst == "articles":
            states(sc)
        t_list = time.perf_counter()
        map_hits()
        t_map = time.perf_counter()
    else:
        done = {}

        def timed(f, key):
            def g():
                f()
                done[key] = time.perf_counter()
            return g
        jobs = [timed(j, "list") for j in list_jobs] + [timed(map_hits, "map")]
        for fut in [r.pool.submit(j) for j in jobs]:
            fut.result()
        # Each list job writes done["list"] as it ends, so the last write is the list's end.
        t_list, t_map = done["list"], done["map"]
    out["listMs"] = (t_list - t0) * 1000
    out["mapMs"] = (max(t_map, t_list) - t0) * 1000
    return out


# ------------------------------------------------------------------ the cases

TEXTS = ["", "canberra", "fl", "flo", "flood", "smith", "school", "bush fire", "2600", "brisbane river", "heritage", "lake"]
VIEWS = [
    ("canberra-city", (149.10, -35.31, 149.16, -35.26), 12.5, "view"),
    ("act", (148.70, -35.95, 149.45, -35.10), 9.0, "view"),
    ("brisbane-cbd", (152.99, -27.49, 153.05, -27.44), 12.5, "view"),
    ("se-qld", (151.80, -28.30, 153.60, -26.30), 8.0, "view"),
    ("australia", (110.0, -45.0, 156.0, -9.0), 4.0, "view"),
    ("everywhere-brisbane", (152.99, -27.49, 153.05, -27.44), 12.5, "all"),
]


def cases():
    out = []
    for name, b, z, scope in VIEWS:
        for t in TEXTS:
            for lst in ["regions", "articles"]:
                out.append({"id": f"{name}|{t or '-'}|{lst}", "view": name, "bbox": b, "zoom": z, "scope": scope, "text": t, "list": lst})
    return out


PLANS = {"a": ["a-now", "a-fix"], "b": ["b-sep", "b"], "c": ["c"]}


def answers(layout: str):
    r = Runner()
    res = {}
    for c in cases():
        plan = PLANS[layout][-1]
        try:
            o = refresh(r, c, plan)
            o.pop("listMs"), o.pop("mapMs")
            res[c["id"]] = o
        except Exception as e:  # noqa: BLE001
            res[c["id"]] = {"error": str(e)[:500]}
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / f"answers-{layout}.json").write_text(json.dumps(res, indent=1, sort_keys=True))
    print(f"{layout}: {sum('error' in v for v in res.values())} errors of {len(res)}")


def compare(x: str = "a", y: str = "b"):
    def load(layout):
        plain, packed = RESULTS / f"answers-{layout}.json", RESULTS / f"answers-{layout}.json.gz"
        return json.loads(plain.read_text() if plain.exists() else gzip.decompress(packed.read_bytes()))
    a, b = load(x), load(y)
    diff = {}
    for k in a:
        d = {f: [a[k].get(f), b[k].get(f)] for f in set(a[k]) | set(b[k]) if a[k].get(f) != b[k].get(f)}
        if d:
            diff[k] = d
    (RESULTS / ("differences.json" if (x, y) == ("a", "b") else f"differences-{x}-{y}.json")).write_text(json.dumps(diff, indent=1, sort_keys=True))
    fields = {}
    for d in diff.values():
        for f in d:
            fields[f] = fields.get(f, 0) + 1
    print(f"{len(diff)} of {len(a)} cases differ; by part: {fields}")


def timing(layout: str, rnd: str, reps: int = 3):
    r = Runner()
    cs = cases()
    for c in cs:  # warm-up pass, not recorded
        for p in PLANS[layout]:
            refresh(r, c, p)
    rows = []
    for rep in range(reps):
        order = [(c, p) for c in cs for p in PLANS[layout]]
        random.Random(rep).shuffle(order)
        for c, p in order:
            r.log = []
            o = refresh(r, c, p)
            rows.append({"case": c["id"], "view": c["view"], "list": c["list"], "text": c["text"], "plan": p, "rep": rep,
                         "listMs": o["listMs"], "mapMs": o["mapMs"], "calls": len(r.log),
                         "callMs": [[n_, round(ms, 1)] for n_, ms in r.log]})
            r.log = None
    RESULTS.mkdir(exist_ok=True)
    (RESULTS / f"times-{layout}-{rnd}.json").write_text(json.dumps(rows))
    print(f"{layout} round {rnd}: {len(rows)} refreshes")


def pct(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p * len(xs)))] if xs else None


def report():
    rows = []
    for f in sorted(RESULTS.glob("times-*.json*")):
        rows += json.loads(gzip.decompress(f.read_bytes()) if f.suffix == ".gz" else f.read_text())
    summary = {}
    for plan in ["a-now", "a-fix", "b-sep", "b", "c"]:
        for lst in ["regions", "articles"]:
            for view in [v[0] for v in VIEWS] + ["all"]:
                sel = [x for x in rows if x["plan"] == plan and x["list"] == lst and (view == "all" or x["view"] == view)]
                if not sel:
                    continue
                summary[f"{plan}|{lst}|{view}"] = {
                    "n": len(sel),
                    "listP50": round(statistics.median(x["listMs"] for x in sel)),
                    "listP95": round(pct([x["listMs"] for x in sel], 0.95)),
                    "mapP50": round(statistics.median(x["mapMs"] for x in sel)),
                    "mapP95": round(pct([x["mapMs"] for x in sel], 0.95)),
                    "calls": round(statistics.mean(x["calls"] for x in sel), 1),
                }
    per_call = {}
    for x in rows:
        for name, ms in x["callMs"]:
            per_call.setdefault(f"{x['plan']}|{name}", []).append(ms)
    summary["perCall"] = {k: {"n": len(v), "p50": round(statistics.median(v), 1), "p95": round(pct(v, 0.95), 1)} for k, v in sorted(per_call.items())}
    (RESULTS / "summary.json").write_text(json.dumps(summary, indent=1))
    for k, v in summary.items():
        if k != "perCall" and k.endswith("|all"):
            print(k, v)
    for k, v in summary["perCall"].items():
        print(k, v)


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "sync":
        lib = Lib()
        lib.ensure_backend(BACKEND, ENDPOINT, "The index-layout benchmark's Fuseki (pattern/bench/layout/fuseki.sh).")
        print("changed:", lib.sync(query_texts()))
    elif cmd == "check":
        answers(sys.argv[2])
    elif cmd == "compare":
        compare(*sys.argv[2:4])
    elif cmd == "time":
        timing(sys.argv[2], sys.argv[3])
    elif cmd == "report":
        report()
    else:
        print(__doc__)
