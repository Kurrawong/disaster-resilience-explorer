"""Time the box variants of queries/ on a QLever server, one query at a time, and write results.json.

Usage: python3 run.py warm|cold|fuseki
  warm    each variant and box once with QLever's cache cleared before the call
  cold    for three boxes, each variant once after a server restart with the OS page cache dropped
  fuseki  counts A, B and C over the boxes whose exact Fuseki totals fuseki-act-answers.json holds
Settings: QLEVER (http://127.0.0.1:7411/), QLEVER_TOKEN, RESTART (the command that restarts the server and waits until it answers; needed for cold).
"""

import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

import fill

QLEVER = os.environ.get("QLEVER", "http://127.0.0.1:7411/")
TOKEN = os.environ.get("QLEVER_TOKEN", "spatial_tok")
HERE = os.path.dirname(os.path.abspath(__file__))
FILES = [f"{k}-{v}.rq" for k in ("features-count", "features-query", "addresses-count") for v in "ABC"]
WARMUP_BOX = [149.05, -35.30, 149.08, -35.28]
COLD_BOXES = ("session-tiny", "session-0.30", "session-australia")


def post(url, data, accept):
    req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(),
                                 headers={"Accept": accept, "Content-Type": "application/x-www-form-urlencoded"})
    t = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        body = e.read()
    return (time.perf_counter() - t) * 1000, json.loads(body)


def clear_cache():
    urllib.request.urlopen(QLEVER + "?" + urllib.parse.urlencode({"cmd": "clear-cache-complete", "access-token": TOKEN}), timeout=30).read()


def spatial(rt):
    if "Spatial Join" in rt.get("description", ""):
        return {"description": rt["description"], "ms": rt.get("operation_time"), "details": rt.get("details")}
    for c in rt.get("children", []):
        s = spatial(c)
        if s:
            return s
    return None


def run(file, box, limit=40):
    q = fill.fill(open(os.path.join(HERE, "queries", file)).read(), fill.args_for(file, box), limit=limit)
    ms, j = post(QLEVER, {"query": q, "send": "100000"}, "application/qlever-results+json")
    if "exception" in j:
        return {"ms": round(ms, 1), "error": j["exception"][:300]}
    res = j.get("res", [])
    out = {"ms": round(ms, 1), "rows": j.get("resultsize")}
    if "count" in file:
        out["count"] = int(res[0][0].split('"')[1])
    out["spatialJoin"] = spatial(j.get("runtimeInformation", {}).get("query_execution_tree", {}))
    return out


def boxes():
    return json.load(open(os.path.join(HERE, "boxes.json")))


def save(key, value):
    path = os.path.join(HERE, "results.json")
    data = json.load(open(path)) if os.path.exists(path) else {}
    data[key] = value
    json.dump(data, open(path, "w"), indent=1)


def warm():
    for f in FILES:
        clear_cache()
        run(f, WARMUP_BOX)
    out = []
    for b in boxes():
        for f in FILES:
            clear_cache()
            r = run(f, b["box"])
            out.append({"box": b["name"], "file": f, **r})
            print(b["name"], f, r.get("ms"), r.get("count", r.get("rows")), "SJ" if r.get("spatialJoin") else "", r.get("error", ""), flush=True)
    save("warm", out)


def cold():
    restart = os.environ["RESTART"]
    out = []
    by_name = {b["name"]: b["box"] for b in boxes()}
    for name in COLD_BOXES:
        for f in FILES:
            subprocess.run(restart, shell=True, check=True, stdout=subprocess.DEVNULL)
            r = run(f, by_name[name])
            out.append({"box": name, "file": f, **r})
            print(name, f, r.get("ms"), r.get("count", r.get("rows")), r.get("error", ""), flush=True)
    save("cold", out)


def fuseki():
    """Count A, B and C over the boxes of fuseki-act-answers.json, whose exact totals a Fuseki ACT slice store gave."""
    out = []
    for c in json.load(open(os.path.join(HERE, "fuseki-act-answers.json"))):
        if c["call"] != "features-query":
            continue
        row = {"box": c["box"], "layers": c["layers"], "fuseki": c["fusekiTotal"]}
        for v in "ABC":
            f = f"features-count-{v}.rq"
            q = fill.fill(open(os.path.join(HERE, "queries", f)).read(), fill.args_for(f, c["box"], c["layers"]))
            clear_cache()
            ms, j = post(QLEVER, {"query": q}, "application/qlever-results+json")
            row[v] = int(j["res"][0][0].split('"')[1]) if "res" in j else j.get("exception", "")[:200]
        out.append(row)
        print(row, flush=True)
    save("fuseki", out)


if __name__ == "__main__":
    {"warm": warm, "cold": cold, "fuseki": fuseki}[sys.argv[1]]()
