"""Run the timed loads as sqlib benchmark experiments, one experiment per system and load.

The loads are ts-benchmarking's (tsb/bench.py at 0829e05):

- warm: the store restarted (so no result cache holds an earlier run's answer), every file of
  the store read once into the OS page cache, the warm-up cases run five
  times, then every case once in random order. No case has run before, so no store answers it
  from a cache of its own result. One experiment version per task.
- hot: the first REPEAT cases of each task, one unmeasured run, then five measured, back to back.
- cold: the first COLD cases of each task, each in its own experiment version, run once after the
  store's container is restarted and the OS page cache is dropped (through a privileged
  container).

Every step of every case is a sqlib argument set named `<system>/<task>/<case>/<step>` in library
asgs-bench; the step map, which says which task, case and step each argument set version stands
for, is written beside the run ids to results/bench/<system>-<load>.json, because sqlib records
no task. sqlib's durationMs is the time from sqlib to the store and back, through the nginx proxy
of proxy/nginx.conf (one new connection to the store per request).

Usage: python3 bench.py <load> [system ...] [--tasks K1 K2 ...]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import subprocess
import time
import urllib.request
from datetime import datetime, timezone

from sqlib import Sqlib, q
from tasks import HERE, PLAIN_TASKS, SYSTEMS

RESULTS = HERE / "results" / "bench"
ARGSETS = HERE / "results" / "argument-sets.json"
LOADS = {
    "warm": {"repeats": 1, "warmupRuns": 0, "randomizeOrder": True},
    "hot": {"repeats": 5, "warmupRuns": 1, "randomizeOrder": False},
    "cold": {"repeats": 1, "warmupRuns": 0, "randomizeOrder": False},
}
COMMON = {"executionStrategy": "sequential", "timeoutMs": 120000, "abortOnError": False}
CONTAINER = {"fuseki": "kg-pattern-fuseki-1", "qlever": "asgs-bench-qlever", "qlever-plain": "asgs-bench-qlever"}
READY = {"fuseki": "http://127.0.0.1:3330/pattern/sparql?query=ASK%7B%7D",
         "qlever": "http://127.0.0.1:7111/?query=ASK%7B%7D", "qlever-plain": "http://127.0.0.1:7111/?query=ASK%7B%7D"}
QLEVER_DIR = os.path.expanduser("~/pattern-data/bench/qlever")


def argument_set_body(lib: Sqlib, name: str, target: str, step) -> dict:
    tuples = [{"variables": s["head"]["vars"], "rows": [{"values": r} for r in s["results"]["bindings"]]}
              for s in step.arguments]
    scalars = [{"parameterKind": "limit", "parameterName": k, "numericValue": v} for k, v in step.limits.items()]
    return {"name": name, "libraryId": lib.library, "scope": "query", "targetId": target,
            "tupleBindings": tuples, "scalarBindings": scalars}


def ensure_argument_set(lib: Sqlib, cache: dict, name: str, target: str, step) -> str:
    """The current version id of the argument set `name`, made or updated to match `step`."""
    body = argument_set_body(lib, name, target, step)
    digest = hashlib.sha256(json.dumps([body["tupleBindings"], body["scalarBindings"], target], sort_keys=True).encode()).hexdigest()
    found = cache.get(name)
    if found and found["digest"] == digest:
        return found["version"]
    if found:
        v = lib.post(f"/argument-sets/{q(found['id'])}/versions",
                     {"tupleBindings": body["tupleBindings"], "scalarBindings": body["scalarBindings"]})
        version = v.get("id") or v.get("currentVersionId")
        cache[name] = {"id": found["id"], "version": version, "digest": digest}
    else:
        made = lib.post("/argument-sets/", body)
        cache[name] = {"id": made["id"], "version": made["currentVersionId"], "digest": digest}
    return cache[name]["version"]


def read_store_files(system: str) -> None:
    if system == "fuseki":
        subprocess.run(["docker", "run", "--rm", "-v", "kg-fuseki:/d:ro", "alpine:3", "sh", "-c",
                        "find /d -type f -exec cat {} + > /dev/null"], check=True)
    else:
        subprocess.run(["sh", "-c", f"find {QLEVER_DIR} -name 'index.*' ! -name '*.tsv' -type f -exec cat {{}} + > /dev/null"],
                       check=True)


def wait_ready(system: str) -> None:
    for _ in range(600):
        try:
            with urllib.request.urlopen(READY[system], timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            pass
        time.sleep(0.5)
    raise RuntimeError(f"{system} did not come back")


def restart_cold(system: str) -> None:
    subprocess.run(["docker", "restart", CONTAINER[system]], check=True, capture_output=True)
    wait_ready(system)
    subprocess.run(["docker", "run", "--rm", "--privileged", "alpine:3", "sh", "-c",
                    "sync; echo 3 > /proc/sys/vm/drop_caches"], check=True, capture_output=True)


def machine() -> dict:
    load1, load5, _ = os.getloadavg()
    return {"load1": round(load1, 2), "load5": round(load5, 2),
            "containers": len(subprocess.run(["docker", "ps", "-q"], capture_output=True, text=True).stdout.split())}


def cases_for(workload: dict, load: str, tasks: list[str] | None) -> list[tuple[str, str, dict]]:
    out = []
    for task, cases in workload["tasks"].items():
        if tasks and task not in tasks:
            continue
        items = list(cases.items())
        if load == "cold":
            items = items[: workload["cold"]]
        elif load == "hot":
            items = items[: workload["repeat"]]
        out += [(task, n, f) for n, f in items]
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("load", choices=list(LOADS))
    ap.add_argument("systems", nargs="*", default=list(SYSTEMS))
    ap.add_argument("--tasks", nargs="+")
    args = ap.parse_args()

    lib = Sqlib()
    workload = json.loads((HERE / "workload.json").read_text())
    queries = lib.queries()
    backends = lib.backends()
    cache = json.loads(ARGSETS.read_text()) if ARGSETS.exists() else {}
    settings = {**COMMON, **LOADS[args.load]}
    RESULTS.mkdir(parents=True, exist_ok=True)
    rng = random.Random(7)

    for system in args.systems:
        cfg = SYSTEMS[system]
        backend = backends[cfg["proxy"]]["id"]
        cases = [c for c in cases_for(workload, args.load, args.tasks)
                 if system != "qlever-plain" or c[0] in PLAIN_TASKS]
        step_map, by_case = {}, []
        for task, name, form in cases:
            specs: dict[str, list[str]] = {}
            steps = cfg["steps"](task, form)
            for i, step in enumerate(steps):
                target = step.query if step.query.startswith("urn:") else queries[step.query]["id"]
                version = lib.get(f"/queries/{q(target)}")["currentVersion"]
                aset = ensure_argument_set(lib, cache, f"{system}/{task}/{name}/{i}", target, step)
                specs.setdefault(version, []).append(aset)
                step_map[aset] = {"task": task, "case": name, "step": i, "steps": len(steps), "role": step.role,
                                  "query": step.query}
            by_case.append((task, name, specs))
        ARGSETS.write_text(json.dumps(cache, indent=1) + "\n")

        exp_name = f"asgs-bench {system} {args.load}"
        listed = lib.get("/benchmark-experiments/", {"library": lib.library})
        listed = listed.get("items", listed) if isinstance(listed, dict) else listed
        experiment = next((e for e in listed if e["name"] == exp_name), None) or lib.post("/benchmark-experiments/", {
            "name": exp_name, "isPartOf": lib.library,
            "description": f"QLever against Fuseki on the ASGS pattern KG: every task on {system}, {args.load} load "
                           f"(pattern/bench/bench.py in asgs-rdf)."})
        eid = q(experiment["id"])

        def run(specs_list: list[dict]) -> dict:
            merged: dict[str, list[str]] = {}
            for specs in specs_list:
                for v, inputs in specs.items():
                    merged.setdefault(v, []).extend(inputs)
            ver = lib.post(f"/benchmark-experiments/{eid}/versions", {
                "subjectSpecs": [{"subject": s, "backends": [backend], "inputs": i} for s, i in merged.items()],
                **settings})
            n = ver["version"]
            lib.post(f"/benchmark-experiments/{eid}/versions/{n}/freeze", {})
            if args.load == "cold":
                restart_cold(system)
            before = machine()
            started = time.monotonic()
            result = lib.post(f"/benchmark-experiments/{eid}/versions/{n}/run", {})
            obs = lib.get(f"/benchmark-experiments/runs/{q(result['run']['id'])}/observations")
            obs = obs.get("items", obs) if isinstance(obs, dict) else obs
            return {"run": result["run"]["id"], "version": n, "seconds": round(time.monotonic() - started, 1),
                    "machine": before, "observations": [
                        {"argumentSetVersion": o.get("argumentSetVersion"), "durationMs": o.get("durationMs"),
                         "success": o.get("success", o.get("status") in (None, "success", "ok")),
                         "run": o.get("runIndex"), "rows": o.get("resultCount"),
                         "error": (o.get("error") or o.get("errorMessage") or None)} for o in obs]}

        if args.load in ("warm", "hot"):
            # A restart empties QLever's result cache, which would otherwise answer cases an
            # earlier run (the answers run, another load) computed; Fuseki is restarted alike.
            subprocess.run(["docker", "restart", CONTAINER[system]], check=True, capture_output=True)
            wait_ready(system)
            read_store_files(system)
            for _ in range(5):
                for task, wcases in workload["warmup"].items():
                    if system == "qlever-plain" and task not in PLAIN_TASKS:
                        continue
                    for form in wcases.values():
                        for step in cfg["steps"](task, form):
                            target = step.query if step.query.startswith("urn:") else queries[step.query]["id"]
                            lib.execute_as(target, backend, step.arguments, step.limits, step.accept)
        if args.load == "cold":
            runs = [run([specs]) for _, _, specs in by_case]
        else:
            per_task: dict[str, list] = {}
            for task, _, specs in by_case:
                per_task.setdefault(task, []).append(specs)
            order = list(per_task)
            if args.load == "warm":
                rng.shuffle(order)
            runs = [run(per_task[t]) for t in order]
        out = RESULTS / f"{system}-{args.load}.json"
        prior = json.loads(out.read_text()) if out.exists() and args.tasks else None
        if prior:
            keep = {k for k, v in prior["steps"].items() if v["task"] not in args.tasks}
            runs = [r for r in prior["runs"] if any(o["argumentSetVersion"] in keep for o in r["observations"])] + runs
            step_map = {**{k: v for k, v in prior["steps"].items() if k in keep}, **step_map}
        out.write_text(json.dumps({"system": system, "load": args.load, "experiment": experiment["id"],
                                   "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                                   "settings": settings, "runs": runs, "steps": step_map}, indent=1) + "\n")
        n_obs = sum(len(r["observations"]) for r in runs)
        failed = sum(1 for r in runs for o in r["observations"] if not o["success"])
        print(f"{exp_name}: {len(runs)} runs, {n_obs} observations, {failed} failed", flush=True)


if __name__ == "__main__":
    main()
