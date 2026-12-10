"""The answers run: every case once on every system through sqlib, normalised, then compared.

Each system's normalised answers go to results/answers-<system>.json. compare() pairs fuseki with
qlever (and qlever with qlever-plain) and writes results/differences.json: per case, whether the
answers agree, and for ranked tasks the top-10 overlap and Kendall tau over the shared items.
A cause is attached from causes.json, written by hand after probing each difference.

Usage: python3 answers.py run [system ...]     python3 answers.py compare
"""

from __future__ import annotations

import json
import sys
import time

from sqlib import Sqlib
from tasks import DIM_NAME, F, HERE, PLAIN_TASKS, SYSTEMS

RESULTS = HERE / "results"
RANKED = ("W1", "W3", "W5")


def value(t: dict | None):
    if t is None:
        return None
    return t["value"]


def rows_of(result) -> list[dict]:
    return [{k: value(v) for k, v in b.items()} for b in result["results"]["bindings"]]


def dim_name(v: str) -> str:
    if v.startswith(F):
        name = v[len(F):]
        return {"docType": "entityType", "docSte": "ancSte", "docSa4": "ancSa4"}.get(name, name)
    if v in DIM_NAME:
        return DIM_NAME[v]
    return "anc" + v[0].upper() + v[1:]  # a level literal: "sa4" -> ancSa4


def normalise(system: str, task: str, results: list) -> dict:
    """One answer per case, the same shape for every system."""
    if not results:
        return {"available": False}
    if task == "K1":
        if system == "fuseki":
            rows = rows_of(results[0])
            return {"total": int(rows[0]["total"]) if rows else 0, "page": [r["iri"] for r in rows]}
        rows, total = rows_of(results[0]), rows_of(results[1])
        return {"total": int(total[0]["total"]) if total else 0, "page": [r["s"] for r in rows]}
    if task in ("K2", "K4", "K5", "K6", "W2"):
        counts = {}
        for res in results:
            for r in rows_of(res):
                if system == "fuseki":
                    d, v, n = dim_name(r["field"]), r.get("value"), int(r["count"])
                else:
                    d, v, n = dim_name(r["dim"]), r["v"], int(r["n"])
                counts[f"{d}|{v}"] = n
        return {"counts": dict(sorted(counts.items()))}
    if task in ("K3", "W4"):
        return {"fids": [int(r["fid"]) for r in rows_of(results[0])]}
    if task == "K7":
        rows = rows_of(results[0])
        return {"rows": sorted(f"{r.get('kind')}|{r.get('key')}|{r.get('value')}|{r.get('label')}" for r in rows)}
    if task == "K8":
        lines = sorted(set(x for x in results[0].splitlines() if x.strip()))
        return {"triples": len(lines), "nonWkt": [x for x in lines if "#asWKT>" not in x],
                "wkt": sum(1 for x in lines if "#asWKT>" in x)}
    if task in RANKED:
        if system == "fuseki":
            rows = rows_of(results[0])
            return {"total": int(rows[0]["total"]) if rows else 0,
                    "page": [r["iri"] for r in rows], "scores": [float(r["score"]) for r in rows]}
        rows, total = rows_of(results[0]), rows_of(results[1])
        return {"total": int(total[0]["total"]) if total else 0,
                "page": [r["s"] for r in rows], "scores": [float(r["score"]) for r in rows]}
    raise KeyError(task)


def run(systems: list[str]) -> None:
    lib = Sqlib()
    queries = lib.queries()
    backends = lib.backends()
    workload = json.loads((HERE / "workload.json").read_text())
    RESULTS.mkdir(exist_ok=True)
    for system in systems:
        cfg = SYSTEMS[system]
        backend = cfg["backend"] if cfg["backend"].startswith("urn:") else backends[cfg["backend"]]["id"]
        out = {}
        for task, cases in workload["tasks"].items():
            if system == "qlever-plain" and task not in PLAIN_TASKS:
                continue
            for name, form in cases.items():
                steps = cfg["steps"](task, form)
                results, ms, error = [], [], None
                for step in steps:
                    target = step.query if step.query.startswith("urn:") else queries[step.query]["id"]
                    t = time.monotonic()
                    try:
                        results.append(lib.execute_as(target, backend, step.arguments, step.limits, step.accept))
                    except RuntimeError as e:
                        error = str(e)[:500]
                        break
                    ms.append(round((time.monotonic() - t) * 1000, 1))
                answer = {"error": error} if error else normalise(system, task, results)
                out[f"{task}/{name}"] = {**answer, "steps": len(steps), "ms": ms}
                print(f"{system} {task}/{name}: {'ERROR ' + error[:120] if error else ms}", flush=True)
        (RESULTS / f"answers-{system}.json").write_text(json.dumps(out, indent=1) + "\n")


def kendall_tau(a: list, b: list) -> float | None:
    shared = [x for x in a if x in b]
    if len(shared) < 2:
        return None
    pos = {x: i for i, x in enumerate(b)}
    conc = disc = 0
    for i in range(len(shared)):
        for j in range(i + 1, len(shared)):
            if pos[shared[i]] < pos[shared[j]]:
                conc += 1
            else:
                disc += 1
    return round((conc - disc) / (conc + disc), 3)


def diff(task: str, a: dict, b: dict) -> dict:
    if a.get("error") or b.get("error"):
        return {"agree": False, "kind": "error", "a": a.get("error"), "b": b.get("error")}
    if not a.get("available", True) or not b.get("available", True):
        return {"agree": False, "kind": "not available"}
    if task == "K1":
        d = {"agree": a["total"] == b["total"] and a["page"] == b["page"], "totals": [a["total"], b["total"]]}
        if a["page"] != b["page"]:
            d["samePageSet"] = set(a["page"]) == set(b["page"])
            d["onlyA"] = [x for x in a["page"] if x not in b["page"]][:5]
            d["onlyB"] = [x for x in b["page"] if x not in a["page"]][:5]
        return d
    if "counts" in a:
        ka, kb = a["counts"], b["counts"]
        bad = {k: [ka.get(k), kb.get(k)] for k in sorted(set(ka) | set(kb)) if ka.get(k) != kb.get(k)}
        return {"agree": not bad, "values": [len(ka), len(kb)], "differing": len(bad), "examples": dict(list(bad.items())[:6])}
    if "fids" in a:
        return {"agree": a["fids"] == b["fids"], "rows": [len(a["fids"]), len(b["fids"])],
                "onlyA": sorted(set(a["fids"]) - set(b["fids"]))[:5], "onlyB": sorted(set(b["fids"]) - set(a["fids"]))[:5]}
    if "rows" in a:
        ra, rb = set(a["rows"]), set(b["rows"])
        return {"agree": ra == rb, "onlyA": sorted(ra - rb)[:6], "onlyB": sorted(rb - ra)[:6]}
    if "triples" in a:
        same = a["nonWkt"] == b["nonWkt"] and a["wkt"] == b["wkt"]
        return {"agree": same, "triples": [a["triples"], b["triples"]], "wkt": [a["wkt"], b["wkt"]],
                "onlyA": sorted(set(a["nonWkt"]) - set(b["nonWkt"]))[:3], "onlyB": sorted(set(b["nonWkt"]) - set(a["nonWkt"]))[:3]}
    if "scores" in a:
        overlap = len(set(a["page"]) & set(b["page"]))
        return {"agree": a["total"] == b["total"] and set(a["page"]) == set(b["page"]),
                "totals": [a["total"], b["total"]], "top10Overlap": overlap,
                "kendallTau": kendall_tau(a["page"], b["page"]), "sameOrder": a["page"] == b["page"]}
    raise KeyError(task)


def compare() -> None:
    answers = {s: json.loads((RESULTS / f"answers-{s}.json").read_text())
               for s in SYSTEMS if (RESULTS / f"answers-{s}.json").exists()}
    causes_path = HERE / "causes.json"
    causes = json.loads(causes_path.read_text()) if causes_path.exists() else {}
    out = {}
    for pair in (("fuseki", "qlever"), ("qlever", "qlever-plain")):
        if not all(p in answers for p in pair):
            continue
        a, b = answers[pair[0]], answers[pair[1]]
        rows = {}
        for case in a:
            if case not in b:
                continue
            d = diff(case.split("/")[0], a[case], b[case])
            if not d["agree"]:
                d["cause"] = causes.get(f"{pair[0]}:{pair[1]}:{case}") or causes.get(case)
            rows[case] = d
        out[f"{pair[0]}:{pair[1]}"] = rows
        n = len(rows)
        bad = [c for c, d in rows.items() if not d["agree"]]
        print(f"{pair[0]} vs {pair[1]}: {n - len(bad)} of {n} agree; differ: {len(bad)}, "
              f"without a cause: {sum(1 for c in bad if not rows[c].get('cause'))}")
    (RESULTS / "differences.json").write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    if sys.argv[1] == "run":
        run(sys.argv[2:] or list(SYSTEMS))
    else:
        compare()
