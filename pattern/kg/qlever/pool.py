#!/usr/bin/env python3
"""Write visitor sessions with distinct arguments for bench.sh, from one recorded app session.

    python3 pattern/kg/qlever/pool.py CALLS.json OUT_DIR A B C QUADS.nq.gz...

CALLS.json is a session that capture.cjs recorded. Each new session is that session with its
arguments moved to other places in the KG; A, B and C are how many sessions each set gets. The
sets share no call: bench.sh warms a store with set A, measures set B once each, and streams set C
for throughput. QUADS are the N-Quads the stores were built from; the values come from them.

A value is moved by its kind, and the same value moves to the same place throughout a session, so
the calls a click makes still agree with each other:

- a region IRI (ed3 or ed4 Mesh Block, SA1 to SA4, SAL, LGA): to the IRI k places further on in
  the code-sorted list of that layer's IRIs, so neighbouring codes stay neighbours;
- a fid (`mesh-block-persons`, a feature filter's fid list): the same, in that layer's sorted fids;
- a search word: to the word k places further on in the sorted words of suburb names and street
  names; a number to another number below 300;
- a map box narrower than 5°: moved with the session's other narrow boxes to centre the first on
  an address point; a wider box (a view of Australia or a state) moved by up to 0.5°.

k differs for every session. Vocabulary is not moved: classification codes, measures, datasets,
states, place types, document types and the two hazard events, because every visitor asks for the
same ones. Calls with only vocabulary (`stats-catalogue`, `places-points`, labels of codes) are
the same in every session. Each call carries `repeat`: "shared" for such a call, "within" for one
its session already made, otherwise null. OUT_DIR/pool.json counts both by kind.

Writes OUT_DIR/{A,B,C}.calls.json (each call carries its session number) and OUT_DIR/pool.json.
"""
import bisect
import gzip
import json
import random
import re
import sys
import urllib.parse as up
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
QUERIES = {p.stem for p in (HERE.parent / "queries").glob("*.rq")}
ASGS = "https://example.org/asgs/"
REGION = re.compile(r"https://example\.org/asgs/((?:ed3|ed4)/(?:mb|sa1|sa2|sa3|sa4|sal|lga))/(\w+)")
SUBJECT = re.compile(r"^<https://example\.org/asgs/((?:ed3|ed4)/(?:mb|sa1|sa2|sa3|sa4|sal|lga))/(\w+)> ")
FID = re.compile(r'^<https://example\.org/asgs/ed4/(\w+)/\w+> <https://example\.org/pattern#fid> "(\d+)"')
SAL_LABEL = re.compile(r'^<https://example\.org/asgs/ed4/sal/\w+> <http://www\.w3\.org/2000/01/rdf-schema#label> "([^"]*)"')
ADDR_LABEL = re.compile(r'^<https://example\.org/asgs/gnaf/address/\w+> <http://www\.w3\.org/2000/01/rdf-schema#label> "([^"]*)"')
ADDR_POINT = re.compile(r'^<https://example\.org/asgs/gnaf/address/\w+/point> <http://www\.opengis\.net/ont/geosparql#asWKT> "<[^>]*> POINT\(([-\d.]+) ([-\d.]+)\)')
# A word of a Lucene query string: lower case, not a field name (docAll:), boost (^4) or fuzzy edit (~1).
WORD = re.compile(r"(?<![\w^~])([a-z0-9]+)(?![\w:])")
FID_ARG = re.compile(r'("fid":\{"type":"literal","value":")(\d+)(")')
BBOX = re.compile(r'"bbox":\[([^\]]*)\]')
FID_LIST = re.compile(r'("property":"urn:jena:lucene:field#fid"\},\[)([\d,]+)(\])')
LAYER = re.compile(r'"urn:jena:lucene:field#layer"\},"(\w+)"')


def call_name(c):
    u = up.urlparse(c["url"])
    if u.path.endswith("/api/execute") and c.get("body"):
        return json.loads(c["body"]).get("targetId", "").split(":")[-1]
    m = re.search(r"/tools/asgs-pattern/([\w-]+)$", u.path)
    return m and m.group(1)


def read_pools(files):
    regions, fids, words, points = defaultdict(set), defaultdict(set), set(), []
    n = npoints = 0
    for f in files:
        with gzip.open(f, "rt", encoding="utf-8", errors="replace") as fh:
            for line in fh:
                n += 1
                if m := SUBJECT.match(line):
                    regions[m.group(1)].add(m.group(2))
                if m := FID.match(line):
                    fids[m.group(1)].add(int(m.group(2)))
                elif m := SAL_LABEL.match(line):
                    words.update(w for w in re.findall(r"[a-z]{4,}", m.group(1).lower()))
                elif m := ADDR_LABEL.match(line):
                    street = m.group(1).split(",")[0].lower()
                    words.update(w for w in re.findall(r"[a-z]{4,}", street))
                elif m := ADDR_POINT.match(line):
                    npoints += 1
                    if npoints % 50 == 0:  # one address point in 50 is enough to choose map centres from
                        lat, lon = float(m.group(1)), float(m.group(2))
                        points.append((lon, lat))
    return ({k: sorted(v) for k, v in regions.items()}, {k: sorted(v) for k, v in fids.items()}, sorted(words), points, n)


def remap(calls, s, nsessions, pools, rng):
    regions, fids, words, points = pools
    memo, absent = {}, Counter()
    centre = rng.choice(points)
    first = None

    def move(kind, pool, value):
        """The value k places after `value` in the sorted pool, wrapping round, with k set by the
        session. Values the pool lacks (a Queensland SA1 in the ACT slice) take the next places
        in turn, so that they stay distinct."""
        if (kind, value) not in memo:
            i = bisect.bisect_left(pool, value)
            if i >= len(pool) or pool[i] != value:
                i += absent[kind]
                absent[kind] += 1
            memo[kind, value] = pool[(i + 1 + (s * len(pool)) // nsessions) % len(pool)]
        return memo[kind, value]

    def region(m):
        layer, code = m.group(1), m.group(2)
        return f"{ASGS}{layer}/{move(layer, regions[layer], code)}" if regions.get(layer) else m.group(0)

    def word(m):
        w = m.group(1)
        if w.isdigit():
            return str((int(w) + 7 * (s + 1)) % 299 + 1)
        return move("word", words, w)

    def box(m):
        nonlocal first
        x0, y0, x1, y1 = (float(v) for v in m.group(1).split(","))
        if x1 - x0 >= 5:
            dx, dy = rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5)
        else:
            if first is None:
                first = (centre[0] - (x0 + x1) / 2, centre[1] - (y0 + y1) / 2)
            dx, dy = first
        return '"bbox":[' + ",".join(f"{v:.6f}" for v in (x0 + dx, y0 + dy, x1 + dx, y1 + dy)) + "]"

    def fid_list(layer):
        pool = fids.get(layer)
        return lambda m: m.group(1) + ",".join(str(move("fid:" + layer, pool, int(x))) for x in m.group(2).split(",")) + m.group(3) if pool else m.group(0)

    out = []
    for c in calls:
        u = up.urlparse(c["url"])
        moved = []
        for key, v in up.parse_qsl(u.query, keep_blank_values=True):
            if key == "query" and v != "*":
                v = WORD.sub(word, v)
            elif key == "filter":
                v = BBOX.sub(box, v)
                if layer := LAYER.search(v):
                    v = FID_LIST.sub(fid_list(layer.group(1)), v)
            moved.append((key, REGION.sub(region, v)))
        url = u._replace(query=up.urlencode(moved, quote_via=up.quote)).geturl()
        body = c.get("body")
        if body:
            body = REGION.sub(region, body)
            if call_name(c) == "mesh-block-persons" and fids.get("mb"):
                body = FID_ARG.sub(lambda m: m.group(1) + str(move("fid:mb", fids["mb"], int(m.group(2)))) + m.group(3), body)
        out.append({"method": c["method"], "url": url, "body": body, "session": s})
    return out


def main():
    calls_file, out_dir, na, nb, nc, *quads = sys.argv[1:]
    na, nb, nc = int(na), int(nb), int(nc)
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    recorded = [c for c in json.load(open(calls_file)) if call_name(c) in QUERIES]
    regions, fids, words, points, nquads = read_pools(quads)
    pools = (regions, fids, words, points)
    rng = random.Random(20261214)
    total = na + nb + nc
    sessions = [remap(recorded, s, total, pools, rng) for s in range(total)]
    # A call repeats within a session when the app asked for it twice; across sessions when it
    # holds only vocabulary. Counted per session, by kind.
    key = lambda c: c["url"] + (c["body"] or "")  # noqa: E731
    sessions_of = defaultdict(set)
    for s in sessions:
        for c in s:
            sessions_of[key(c)].add(c["session"])
    within, across = Counter(), Counter()
    seen0 = set()
    for c in sessions[0]:
        k = key(c)
        if k in seen0:
            within[call_name(c)] += 1
        elif len(sessions_of[k]) > 1:
            across[call_name(c)] += 1
        seen0.add(k)
    # Mark each call: "within" when its session asked for it before, "shared" when another
    # session asks for it too. bench.sh reports the marked calls apart.
    for s in sessions:
        asked = set()
        for c in s:
            k = key(c)
            c["repeat"] = "within" if k in asked else "shared" if len(sessions_of[k]) > 1 else None
            asked.add(k)
    sets = {"A": sessions[:na], "B": sessions[na:na + nb], "C": sessions[na + nb:]}
    for name, ss in sets.items():
        json.dump([c for s in ss for c in s], open(out / f"{name}.calls.json", "w"))
    report = {
        "recordedCalls": len(recorded),
        "sessions": {k: len(v) for k, v in sets.items()},
        "callsPerSet": {k: sum(len(s) for s in v) for k, v in sets.items()},
        "quadsRead": nquads,
        "poolSizes": {**{k: len(v) for k, v in regions.items()}, **{f"fid {k}": len(v) for k, v in fids.items()}, "words": len(words), "points": len(points)},
        "distinctCalls": len(sessions_of),
        "allCalls": sum(len(s) for s in sessions),
        "repeatsWithinASession": dict(within),
        "sharedWithOtherSessionsByKind": dict(across),
    }
    json.dump(report, open(out / "pool.json", "w"), indent=1)
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
