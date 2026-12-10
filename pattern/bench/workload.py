"""Write workload.json: the cases of every task, shared by all systems.

The feature filters are the 35 of pattern/kg/measure.mjs (filters()), minus the cell prefix, which
no QLever query here takes, with text written as the Area Brief sends it (each word a prefix,
AND-ed). Article terms come from QLever's words file: lower-case letters only, at least four
letters, in three bands of document frequency over the 15,502 text items, drawn with a fixed seed.
Features for K7 and K8 and items for W4 are drawn from Fuseki, also with a fixed seed.

Usage: python3 workload.py      (needs Fuseki on 127.0.0.1:3330 and ~/pattern-data/bench/qlever)
"""

from __future__ import annotations

import json
import random
import re
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
B = "https://example.org/asgs/ed4/"
A = "https://example.org/asgs/def#"
FUSEKI = "http://127.0.0.1:3330/pattern/sparql"
WORDS = Path.home() / "pattern-data/bench/qlever/index.wordsfile.tsv"
DOCS = 15502
REPEAT = 5
COLD = 3


def anc(level: str, code: str) -> str:
    return f"{B}{level}/{code}"


FILTERS = {
    "all": {},
    "text-braid": {"words": ["braid*"]},
    "text-wagga": {"words": ["wagga*"]},
    "text-north": {"words": ["north*"]},
    "text-sydney": {"words": ["sydney*"]},
    "text-mel": {"words": ["mel*"]},
    "text-st-kilda": {"words": ["st*", "kilda*"]},
    "text-port-mac": {"words": ["port*", "mac*"]},
    "text-code-prefix": {"words": ["1*"]},
    "text-code-10102": {"words": ["10102*"]},
    "text-and-layer": {"words": ["north*"], "layer": ["sa2"]},
    "text-and-state": {"words": ["east*"], "ancestor": [anc("ste", "2")]},
    "layer-sa2": {"layer": ["sa2"]},
    "layer-sa3-sa4": {"layer": ["sa3", "sa4"]},
    "layer-mb": {"layer": ["mb"]},
    "anc-nsw": {"ancestor": [anc("ste", "1")]},
    "anc-gsyd": {"ancestor": [anc("gccsa", "1GSYD")]},
    "anc-sa4-101": {"ancestor": [anc("sa4", "101")]},
    "anc-sa3-10102": {"ancestor": [anc("sa3", "10102")]},
    "anc-two-states": {"ancestor": [anc("ste", "3"), anc("ste", "5")]},
    "change-new": {"changeLabel": ["New"]},
    "area-small": {"areaMax": 1},
    "area-large": {"areaMin": 10000},
    "area-mid-sa2": {"areaMin": 10, "areaMax": 100, "layer": ["sa2"]},
    "type-sa2": {"entityType": [A + "StatisticalArea2"]},
    "bbox-aus": {"bbox": [112, -44, 154, -10]},
    "bbox-sydney": {"bbox": [150.6, -34.2, 151.4, -33.5]},
    "bbox-melbourne": {"bbox": [144.6, -38.1, 145.3, -37.6]},
    "bbox-brisbane-sa1": {"bbox": [152.8, -27.7, 153.3, -27.2], "layer": ["sa1"]},
    "bbox-canberra-small": {"bbox": [149.10, -35.32, 149.16, -35.26]},
    "bbox-outback": {"bbox": [130, -27, 135, -22]},
    "bbox-text": {"bbox": [150, -35, 152, -33], "words": ["north*"]},
    "bbox-layer-anc": {"bbox": [150, -35, 152, -33], "layer": ["sa2"], "ancestor": [anc("gccsa", "1GSYD")]},
    "combo-all": {"words": ["north*"], "layer": ["sa2", "sa3"], "changeLabel": ["No change"], "areaMin": 1,
                  "bbox": [140, -40, 155, -25]},
}

# K3: one layer, a box and a budget; four box sizes (country, state, region, about 10 km).
BOXES = {"aus": [112, -44, 154, -10], "nsw": [141, -37.5, 153.7, -28.2], "sydney": [150.6, -34.2, 151.4, -33.5],
         "canberra-10km": [149.08, -35.33, 149.18, -35.25]}


def sparql(query: str) -> list[dict]:
    req = urllib.request.Request(FUSEKI, data=urllib.parse.urlencode({"query": query}).encode(),
                                 headers={"Accept": "application/sparql-results+json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return [{k: v["value"] for k, v in b.items()} for b in json.load(r)["results"]["bindings"]]


def doc_terms(rng: random.Random) -> dict[str, list[str]]:
    df: Counter = Counter()
    seen: set = set()
    word = re.compile(r"^[a-z]{4,}$")
    with WORDS.open(encoding="utf-8") as f:
        for line in f:
            w, is_entity, rec, _ = line.rstrip("\n").split("\t")
            if int(rec) > DOCS:
                break
            if is_entity == "0" and word.match(w) and (w, rec) not in seen:
                seen.add((w, rec))
                df[w] += 1
    bands = {"rare": (5, 20), "medium": (100, 500), "common": (2000, 6000)}
    out = {}
    for name, (lo, hi) in bands.items():
        pool = sorted(w for w, n in df.items() if lo <= n <= hi)
        out[name] = rng.sample(pool, 8)
    return out


def main() -> None:
    rng = random.Random(20261126)
    tasks: dict[str, dict] = {}
    tasks["K1"] = {n: f for n, f in FILTERS.items() if n != "all"}
    tasks["K2"] = dict(FILTERS)
    tasks["K3"] = {}
    for layer in ("mb", "sa1", "sa2"):
        for bname, box in BOXES.items():
            for budget in ((1000, 10000, 100000) if layer == "mb" else (10000,)):
                tasks["K3"][f"{layer}-{bname}-{budget}"] = {"layer": [layer], "bbox": box, "budget": budget}
    k45 = ["all", "anc-nsw", "anc-gsyd", "anc-sa4-101", "change-new", "area-small", "bbox-sydney", "bbox-melbourne",
           "text-north"]
    tasks["K4"] = {}
    tasks["K5"] = {}
    for n in k45:
        f = {k: v for k, v in FILTERS[n].items() if k != "layer"}
        for r in (6, 7, 8):
            tasks["K4"][f"{n}-mb-cell{r}"] = {**f, "layer": ["mb"], "count": f"cell{r}"}
        for lvl in ("Sa4", "Sa3", "Sa2"):
            tasks["K5"][f"{n}-mb-anc{lvl}"] = {**f, "layer": ["mb"], "count": f"anc{lvl}"}
    tasks["K6"] = {"facets-sa4": {}, "facets-ste": {"facets": ["layer", "entityType", "changeLabel", "ancSte"]},
                   "facets-sa2": {"facets": ["layer", "entityType", "changeLabel", "ancSa2"]}}
    feats = sparql("""PREFIX pat: <https://example.org/pattern#>
SELECT ?s ?layer ?fid WHERE { ?s pat:layer ?layer ; pat:fid ?fid } ORDER BY ?s""")
    by_layer: dict[str, list] = {}
    for r in feats:
        by_layer.setdefault(r["layer"], []).append(r)
    picks = []
    for layer, n in (("ste", 2), ("gccsa", 2), ("sa4", 2), ("sa3", 3), ("sa2", 4), ("sa1", 4), ("mb", 5)):
        picks += rng.sample(by_layer[layer], n)
    tasks["K7"] = {f"{p['layer']}-{p['fid']}": {"layer": p["layer"], "fid": int(p["fid"])} for p in picks}
    tasks["K8"] = {f"{p['layer']}-{p['fid']}": {"iri": p["s"]} for p in picks if p["layer"] != "ste"}
    terms = doc_terms(rng)
    tasks["W1"] = {f"{band}-{w}": {"words": [w]} for band, ws in terms.items() for w in ws[:6]}
    tasks["W2"] = {f"{band}-{w}": {"words": [w]} for band, ws in terms.items() for w in ws[:4]}
    areas = [("ste", anc("ste", "1")), ("ste", anc("ste", "2")), ("sa4", anc("sa4", "101")), ("sa4", anc("sa4", "206")),
             ("sa2", anc("sa2", "101021007"))]
    tasks["W3"] = {f"{band}-{w}-{lvl}-{a.rsplit('/', 1)[1]}": {"words": [w], "area": [lvl, a]}
                   for band in ("medium", "common") for w in terms[band][:2] for lvl, a in areas}
    common, medium = terms["common"], terms["medium"]
    w5 = {}
    for i in range(5):
        w5[f"and-{common[i]}-{medium[i]}"] = {"words": [common[i], medium[i]], "op": "and"}
        w5[f"and-{common[i]}-{common[i + 1]}"] = {"words": [common[i], common[i + 1]], "op": "and"}
    for i in range(5):
        w5[f"or-{medium[i]}-{medium[i + 1]}"] = {"words": [medium[i], medium[i + 1]], "op": "or"}
    for p in ("gold rush", "railway station", "local government", "heritage listed", "south australia"):
        w5["phrase-" + p.replace(" ", "-")] = {"words": p.split(), "op": "phrase"}
    for p in ("gold*", "rail*", "past*", "mine*", "coast*"):
        w5["prefix-" + p[:-1]] = {"words": [p], "op": "and"}
    tasks["W5"] = w5
    items = sparql("""PREFIX dcterms: <http://purl.org/dc/terms/> PREFIX txt: <https://example.org/asgs/text/def#>
SELECT ?item WHERE { ?item a txt:WikipediaArticle ; dcterms:spatial ?r } ORDER BY ?item""")
    tasks["W4"] = {i["item"].rsplit("/", 1)[1]: {"item": i["item"]} for i in rng.sample(items, 10)}
    # Warm-up cases: one per task, not measured (the bench reruns them five times first).
    warmup = {t: dict([next(iter(cases.items()))]) for t, cases in tasks.items()}
    out = {"repeat": REPEAT, "cold": COLD, "terms": terms, "warmup": warmup, "tasks": tasks}
    (HERE / "workload.json").write_text(json.dumps(out, indent=1) + "\n")
    print({t: len(c) for t, c in tasks.items()})


if __name__ == "__main__":
    main()
