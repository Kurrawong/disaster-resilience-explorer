# /// script
# requires-python = ">=3.11"
# dependencies = ["duckdb", "shapely>=2", "pyarrow", "numpy"]
# ///
"""Travel-time precompute (pattern/travel/README.md): drive times from the Mesh Blocks of one hazard
study polygon (TRAVEL_STUDY, default yasi-2011), for each scenario in studies/<stem>/scenarios.geojson,
from a Valhalla service. Three parts, each writing its files into the output directory:

  hospital  nearest-mb.parquet, nearest-sa1.parquet, surfaces-mb.parquet, surfaces-sa1.parquet,
            facilities.csv: minutes to the nearest OSM hospitals
  exit      exit-mb.parquet, exit-sa1.parquet, exits.csv, exit-routes.geojson: minutes to the nearest
            road crossing of the study boundary, and each SA1's route to its crossing
  rings     rings-sa1.parquet: minutes from one point per SA1 to every Mesh Block

Every run writes scenarios.json and report.json. Run through `just pattern::travel`, which builds or
reuses the tiles and starts the service (tiles.sh). By hand, with the service on TRAVEL_URL:

  uv run --script pattern/travel/precompute.py <output directory> [hospital] [exit] [rings]
  uv run --script pattern/travel/precompute.py <output directory> rings-sample   # time 50 origins
  uv run --script pattern/travel/precompute.py --region-polygon <geojson>   # the extract polygon only
  uv run --script pattern/travel/precompute.py --surfaces-sa1 <output directory>   # surfaces-sa1.parquet
                                                    # from the surfaces-mb.parquet there, no Valhalla

Settings (environment): PATTERN_DATA, PATTERN_RELEASE, STATS_DATA, TRAVEL_DATA as in
pattern/justfile; TRAVEL_STUDY, the study stem (default yasi-2011); TRAVEL_URL (default
http://localhost:8002); TRAVEL_CONTAINER (default travel-valhalla), whose memory the report samples; TRAVEL_SCENARIOS, a comma-separated list of
scenario ids for the rings part (default all).
"""
import json, math, os, random, resource, sqlite3, subprocess, sys, threading, time, urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb, numpy as np, pyarrow as pa, pyarrow.parquet as pq, shapely

SPEC = Path(__file__).resolve().parent
HOME = Path.home()
PATTERN_DATA = Path(os.environ.get("PATTERN_DATA", HOME / "pattern-data"))
REL = PATTERN_DATA / "release" / os.environ.get("PATTERN_RELEASE", "ed4-pattern-1")
GPKG = PATTERN_DATA / "sources/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg"
STATS_DATA = Path(os.environ.get("STATS_DATA", HOME / "stats-data"))
MB_COUNTS = STATS_DATA / "work/out/long/mb-counts.parquet"  # job pattern/stats/jobs/mb-counts
CG_MB = STATS_DATA / "sources/CG_MB_2021_MB_2026.csv"
TRAVEL_DATA = Path(os.environ.get("TRAVEL_DATA", HOME / "travel-data"))
OSM_DIR = TRAVEL_DATA / "osm"
URL = os.environ.get("TRAVEL_URL", "http://localhost:8002")
CONTAINER = os.environ.get("TRAVEL_CONTAINER", "travel-valhalla")
IMAGE = "ghcr.io/valhalla/valhalla-scripted@sha256:dc1af2bbb61dbc9b8fda66a10cd32eaa85cbf473d19506ff73c542053c479fbc"
OSMIUM = "iboates/osmium@sha256:b051860d7c60841f9cea53a7a2dc61340f042900f0632d5ab9aca78641e16089"
LIMITS = ["--memory", "8g", "--memory-swap", "8g", "--cpus", "4"]
# The study: its polygon in pattern/study/areas, and in studies/<stem>/ its study.json and scenarios.
# study.json: region (the name of the road extract and its tiles), region_states and
# region_buffer_deg (the ASGS 2026 states whose union, buffered, cuts the extract), land_states (the
# states whose union is land for the boundary crossings), centre and facilities (the hospitals kept
# are the nearest that many to centre, then any other that is nearest to an origin).
STEM = os.environ.get("TRAVEL_STUDY", "yasi-2011")
STUDY_DIR = SPEC / "studies" / STEM
STUDY = SPEC.parent / f"study/areas/{STEM}.geojson"
CONF = json.load(open(STUDY_DIR / "study.json"))
REGION = CONF["region"]
CENTRE = tuple(CONF["centre"])
N_FACILITIES = CONF["facilities"]
CAP_MIN = 360
# OSM highway values counted as drivable roads for the boundary crossings. Tracks and service roads
# are left out: they are mostly station and property access that ends past the boundary.
ROAD_CLASSES = ["motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential",
                "living_street", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link"]
DEDUP_KM = 1.0
# Matrix requests in flight at once; matches the 4 service threads tiles.sh starts.
CHUNK, WORKERS = 250, int(os.environ.get("TRAVEL_WORKERS", "4"))
# Ring requests go in blocks of 50 origins by 300 Mesh Blocks. One request of 10 origins by all
# 1,816 Mesh Blocks, 4 at a time, took the service past its 8 GiB on 2026-12-09: CostMatrix holds
# an expansion per location, and each one here spans the study.
RING_CHUNK, RING_TCHUNK = 50, 300
ROUTE_TOLERANCE = 0.0005  # degrees, about 50 m: the route lines are simplified to this
I16 = pa.int16()


def db():
    """A DuckDB connection held to 4 GB and 4 threads."""
    c = duckdb.connect()
    c.execute("SET memory_limit='4GB'; SET threads=4")
    return c


def load_scenarios():
    """scenarios.geojson: one feature per scenario; a Polygon closes the roads inside it
    (exclude_polygons), a Point the road edge nearest it (exclude_locations)."""
    out = []
    for f in json.load(open(STUDY_DIR / "scenarios.geojson"))["features"]:
        p, g = f["properties"], f["geometry"]
        s = {"id": p["id"], "label": p["label"], "form": p["form"], "wkt": None, "extra": {}}
        if p["form"] == "exclude_polygons":
            s["wkt"] = shapely.geometry.shape(g).wkt
            s["extra"] = {"exclude_polygons": g["coordinates"]}
        elif p["form"] == "exclude_locations":
            s["wkt"] = shapely.geometry.shape(g).wkt
            s["extra"] = {"exclude_locations": [{"lon": g["coordinates"][0], "lat": g["coordinates"][1]}]}
        elif p["form"] is not None:
            raise SystemExit(f"scenario {p['id']}: unknown form {p['form']}")
        out.append(s)
    return out


SCENARIOS = load_scenarios()
SIDS = [s["id"] for s in SCENARIOS]


def states(codes):
    """The union of ASGS 2026 state polygons."""
    rows = db().execute(f"select geometry from '{REL}/ste.parquet' where code in ({','.join(repr(c) for c in codes)})").fetchall()
    return shapely.union_all([shapely.from_wkb(r[0]) for r in rows])


def region_shape():
    """The extract polygon: the union of the region's states, buffered (Queensland: by 0.05 degrees)."""
    return states(CONF["region_states"]).buffer(CONF["region_buffer_deg"]).simplify(0.02)


def region_polygon(path):
    json.dump({"type": "Feature", "properties": {}, "geometry": shapely.geometry.mapping(region_shape())}, open(path, "w"))


def study_polygon():
    return shapely.geometry.shape(json.load(open(STUDY))["features"][0]["geometry"])


def post(action, body):
    req = urllib.request.Request(f"{URL}/{action}", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=1800) as r:
        return json.loads(r.read())


def to_minutes(seconds):
    """Seconds to whole minutes; None above the cap or unreachable."""
    if seconds is None:
        return None
    m = round(seconds / 60)
    return m if m <= CAP_MIN else None


def km(a, b):
    """Distance in km between two (lon, lat) points (haversine, radius 6371 km)."""
    r = math.pi / 180
    h = math.sin((b[1] - a[1]) * r / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin((b[0] - a[0]) * r / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


class Memory:
    """Peak memory per step: this process's resident set (from getrusage, a high-water mark over the
    whole run) and the Valhalla container's cgroup memory.current, sampled every 0.5 s."""

    def __init__(self):
        self.cg = None
        try:
            cid = subprocess.run(["docker", "inspect", CONTAINER, "--format", "{{.Id}}"],
                                 capture_output=True, text=True, check=True).stdout.strip()
            p = Path(f"/sys/fs/cgroup/system.slice/docker-{cid}.scope/memory.current")
            self.cg = p if p.exists() else None
        except subprocess.CalledProcessError:
            pass
        self.peak, self.steps = 0, {}
        threading.Thread(target=self._sample, daemon=True).start()

    def _sample(self):
        while self.cg:
            try:
                self.peak = max(self.peak, int(self.cg.read_text()))
            except OSError:
                return
            time.sleep(0.5)

    def step(self, name):
        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
        self.steps[name] = {"precompute_peak_gib": round(rss / 2**30, 2),
                            "valhalla_peak_gib": round(self.peak / 2**30, 2) if self.cg else None}
        self.peak = 0
        print(f"{name}: memory {self.steps[name]}", flush=True)


# ---- inputs ---------------------------------------------------------------------------------
def origins():
    """Every Mesh Block whose point on surface lies inside the study polygon, routed from that point."""
    poly = study_polygon()
    shapely.prepare(poly)
    b = poly.bounds
    rows = db().execute(f"""select fid, code, parent, geometry from '{REL}/mb.parquet'
        where bbox.xmin<{b[2]} and bbox.xmax>{b[0]} and bbox.ymin<{b[3]} and bbox.ymax>{b[1]}""").fetchall()
    out = []
    for fid, code, parent, g in rows:
        p = shapely.from_wkb(g).point_on_surface()
        if poly.contains(p):
            out.append({"fid": fid, "code": code, "sa1": parent, "lon": round(p.x, 6), "lat": round(p.y, 6)})
    return sorted(out, key=lambda o: o["fid"])


def facilities(O):
    """The N_FACILITIES OSM hospitals inside the extract polygon nearest CENTRE, then any other
    hospital there that is the nearest in a straight line to an origin, in order of distance from
    CENTRE. A hospital outside the extract has no roads to route to."""
    gj = TRAVEL_DATA / f"work/hospitals-{REGION}.geojson"
    gj.parent.mkdir(exist_ok=True)
    subprocess.run(["docker", "run", "--rm", *LIMITS, "-v", f"{OSM_DIR}:/in:ro", "-v", f"{gj.parent}:/out",
                    OSMIUM, "export", f"/in/hospitals-{REGION}.osm.pbf", "--add-unique-id=type_id",
                    "-f", "geojson", "-o", f"/out/hospitals-{REGION}.geojson", "--overwrite"], check=True)
    pts, region = [], region_shape()
    shapely.prepare(region)
    for f in json.load(open(gj))["features"]:
        if f["properties"].get("amenity") != "hospital":
            continue
        g = shapely.geometry.shape(f["geometry"]).point_on_surface()
        if not region.contains(g):
            continue
        t, i = f["id"][0], f["id"][1:]
        if t == "a":  # osmium area id: 2 * way id, or 2 * relation id + 1
            t, i = ("w", str(int(i) // 2)) if int(i) % 2 == 0 else ("r", str(int(i) // 2))
        kind = {"n": "node", "w": "way", "r": "relation"}[t]
        pts.append({"osm_id": f"{kind}/{i}",
                    "name": f["properties"].get("name"), "lon": round(g.x, 6), "lat": round(g.y, 6)})
    pts.sort(key=lambda h: math.hypot(h["lon"] - CENTRE[0], h["lat"] - CENTRE[1]))
    kept = []
    for h in pts:
        # Drop a second mapping of the same place: same spot, or the same name within about 2 km.
        if any((round(h["lon"], 3), round(h["lat"], 3)) == (round(k["lon"], 3), round(k["lat"], 3))
               or (h["name"] and h["name"] == k["name"]
                   and math.hypot(h["lon"] - k["lon"], h["lat"] - k["lat"]) < 0.02) for k in kept):
            continue
        kept.append(h)
    near = {min(range(len(kept)), key=lambda j: math.hypot(kept[j]["lon"] - o["lon"], kept[j]["lat"] - o["lat"]))
            for o in O}
    return kept[:N_FACILITIES] + [kept[j] for j in sorted(near) if j >= N_FACILITIES]


def mb_persons(codes):
    """Census 2021 usual residents per Ed4 Mesh Block: Ed3 counts moved by the ABS MB correspondence."""
    c = db()
    c.execute("create temp table want(code varchar)")
    c.executemany("insert into want values (?)", [[x] for x in codes])
    rows = c.execute(f"""
        with p as (select replace(region, 'https://example.org/asgs/ed3/mb/', '') mb21, cast(value as double) v
                   from '{MB_COUNTS}' where measure = 'https://example.org/asgs/stat/measure/persons'),
             cg as (select cast(MB_CODE_2021 as varchar) mb21, cast(MB_CODE_2026 as varchar) mb26,
                           cast(RATIO_FROM_TO as double) r from read_csv('{CG_MB}', all_varchar=true))
        select w.code, coalesce(sum(p.v * cg.r), 0)
        from want w left join cg on cg.mb26 = w.code left join p on p.mb21 = cg.mb21
        group by w.code""").fetchall()
    return dict(rows)


def crossings():
    """Points where drivable OSM roads cross the study boundary on land: the boundary within the
    union of the study's land states. Points within 1 km of a point already kept are dropped, taking the
    higher road class first, so a dual carriageway or a road that crosses twice counts once."""
    poly = study_polygon()
    edge = poly.exterior
    ste = states(CONF["land_states"])
    land_edge = edge.intersection(ste)
    work = TRAVEL_DATA / "work"
    work.mkdir(exist_ok=True)
    ring = land_edge.buffer(0.02)
    json.dump({"type": "Feature", "properties": {}, "geometry": shapely.geometry.mapping(ring)},
              open(work / "study-edge.geojson", "w"))
    dock = ["docker", "run", "--rm", *LIMITS, "--user", f"{os.getuid()}:{os.getgid()}",
            "-v", f"{OSM_DIR}:/osm:ro", "-v", f"{work}:/work", OSMIUM]
    subprocess.run([*dock, "extract", "-p", "/work/study-edge.geojson", f"/osm/{REGION}.osm.pbf",
                    "-o", "/work/study-edge.osm.pbf", "--overwrite"], check=True)
    subprocess.run([*dock, "tags-filter", "/work/study-edge.osm.pbf", *[f"w/highway={c}" for c in ROAD_CLASSES],
                    "-o", "/work/study-edge-roads.osm.pbf", "--overwrite"], check=True)
    subprocess.run([*dock, "export", "/work/study-edge-roads.osm.pbf", "--add-unique-id=type_id",
                    "--geometry-types=linestring", "-f", "geojson", "-o", "/work/study-edge-roads.geojson",
                    "--overwrite"], check=True)
    rank = {c: k for k, c in enumerate(ROAD_CLASSES)}
    cands = []
    for f in json.load(open(work / "study-edge-roads.geojson"))["features"]:
        pr = f["properties"]
        if pr.get("highway") not in rank:
            continue
        x = shapely.geometry.shape(f["geometry"]).intersection(land_edge)
        for p in shapely.get_parts(x):
            if p.is_empty:
                continue
            if p.geom_type != "Point":
                p = p.representative_point()
            cands.append({"osm_id": "way/" + f["id"][1:], "name": pr.get("name") or pr.get("ref") or "",
                          "ref": pr.get("ref") or "", "highway": pr["highway"],
                          "lon": round(p.x, 6), "lat": round(p.y, 6)})
    cands.sort(key=lambda c: (rank[c["highway"]], c["lon"], c["lat"]))
    kept = []
    for c in cands:
        if all(km((c["lon"], c["lat"]), (k["lon"], k["lat"])) >= DEDUP_KM for k in kept):
            kept.append(c)
    kept.sort(key=lambda c: (c["lon"], c["lat"]))
    return kept


# ---- routing --------------------------------------------------------------------------------
def matrix(S, T, extra, chunk=CHUNK, tchunk=None):
    """Seconds from each source to each target, as rows; None where Valhalla finds no route. The
    matrix goes in blocks of chunk sources by tchunk targets (default all), one request per block."""
    tchunk = tchunk or len(T)
    sb = [(i, S[i:i + chunk]) for i in range(0, len(S), chunk)]
    tb = [(j, T[j:j + tchunk]) for j in range(0, len(T), tchunk)]
    out = [[None] * len(T) for _ in S]

    def run(block):
        (i, sc), (j, tc) = block
        d = post("sources_to_targets", {"sources": [{"lat": o["lat"], "lon": o["lon"]} for o in sc],
                                        "targets": [{"lat": t["lat"], "lon": t["lon"]} for t in tc],
                                        "costing": "auto", **extra})
        for a, row in enumerate(d["sources_to_targets"]):
            out[i + a][j:j + len(row)] = [x.get("time") for x in row]

    t = time.time()
    with ThreadPoolExecutor(WORKERS) as ex:
        list(ex.map(run, [(a, b) for a in sb for b in tb]))
    return time.time() - t, out


def run_matrix(S, T, chunk=CHUNK, sids=None, tchunk=None):
    """Minutes per scenario (rows of S, columns of T) and the seconds each scenario took."""
    minutes, secs = {}, {}
    for s in SCENARIOS:
        if sids and s["id"] not in sids:
            continue
        el, rows = matrix(S, T, s["extra"], chunk, tchunk)
        secs[s["id"]] = round(el, 1)
        minutes[s["id"]] = [[to_minutes(x) for x in r] for r in rows]
        print(f"  {s['id']}: {el:.1f} s", flush=True)
    return minutes, secs


def nearest(row):
    best = None
    for j, m in enumerate(row):
        if m is not None and (best is None or m < best[0]):
            best = (m, j)
    return best or (None, None)


def decode6(s):
    """A Valhalla polyline6 string to [(lon, lat)]."""
    out, i, lat, lon = [], 0, 0, 0
    while i < len(s):
        vals = []
        for _ in range(2):
            r = sh = 0
            while True:
                b = ord(s[i]) - 63
                i += 1
                r |= (b & 0x1F) << sh
                sh += 5
                if b < 0x20:
                    break
            vals.append(~(r >> 1) if r & 1 else r >> 1)
        lat += vals[0]
        lon += vals[1]
        out.append((lon / 1e6, lat / 1e6))
    return out


# ---- SA1 aggregation ------------------------------------------------------------------------
class Sa1s:
    """The SA1s of the origins: per SA1 fid the indexes of its origins, their persons, and the
    most-populated Mesh Block (ties to the lower fid), whose point stands for the SA1."""

    def __init__(self, O, persons):
        sa1_fid = dict(db().execute(f"select code, fid from '{REL}/sa1.parquet'").fetchall())
        self.groups = defaultdict(list)
        for i, o in enumerate(O):
            self.groups[sa1_fid[o["sa1"]]].append(i)
        self.fids = sorted(self.groups)
        self.of = {o["fid"]: sa1_fid[o["sa1"]] for o in O}
        self.wt = [persons.get(o["code"], 0) for o in O]
        self.rep = {s: min(self.groups[s], key=lambda i: (-self.wt[i], O[i]["fid"])) for s in self.fids}

    def mean(self, s, vals, notes, label):
        """Mean over the SA1's origins with a value, weighted by persons; the plain mean where those
        origins have no persons. vals is indexed like O; None is left out."""
        idx = self.groups[s]
        have = [i for i in idx if vals[i] is not None]
        if len(have) < len(idx):
            notes[f"{label}: SA1s with some Mesh Blocks over the cap"] += 1
        if not have:
            return None, have
        wts = [self.wt[i] for i in have]
        if sum(wts) == 0:
            notes[f"{label}: SA1s with no persons, unweighted"] += 1
            wts = [1] * len(have)
        return round(sum(w * vals[i] for w, i in zip(wts, have)) / sum(wts)), have


def nearest_tables(here, prefix, O, sa1s, near, notes):
    """<prefix>-mb.parquet and <prefix>-sa1.parquet: per fid and scenario the minutes to the nearest
    target and its index. An SA1 takes the weighted mean of its Mesh Block minutes and the target
    nearest to most of its Mesh Blocks (ties to the lower index)."""
    col = {"nearest": "hospital", "exit": "exit"}[prefix]
    tgt = {"nearest": "facility", "exit": "crossing"}[prefix]
    cols = {"fid": pa.array([o["fid"] for o in O], pa.int32())}
    for sid in SIDS:
        cols[f"{col}.{sid}"] = pa.array([n[0] for n in near[sid]], I16)
        cols[f"{col}.{sid}.{tgt}"] = pa.array([n[1] for n in near[sid]], I16)
    pq.write_table(pa.table(cols), here / f"{prefix}-mb.parquet", compression="zstd")
    cols = {"fid": pa.array(sa1s.fids, pa.int32())}
    sa1_target = {}
    for sid in SIDS:
        vals, tg = [], []
        for s in sa1s.fids:
            v, have = sa1s.mean(s, [n[0] for n in near[sid]], notes, f"{prefix} {sid}")
            vals.append(v)
            if v is None:
                tg.append(None); continue
            cnt = Counter(near[sid][i][1] for i in have)
            tg.append(min(cnt, key=lambda f: (-cnt[f], f)))
        cols[f"{col}.{sid}"] = pa.array(vals, I16)
        cols[f"{col}.{sid}.{tgt}"] = pa.array(tg, I16)
        sa1_target[sid] = dict(zip(sa1s.fids, zip(vals, tg)))
    pq.write_table(pa.table(cols), here / f"{prefix}-sa1.parquet", compression="zstd")
    return sa1_target


def write_surfaces_sa1(here, O, persons):
    """surfaces-sa1.parquet from surfaces-mb.parquet: per SA1, facility and scenario, the mean of the
    SA1's Mesh Block minutes weighted by persons, as in nearest-sa1.parquet. Mesh Blocks absent from
    surfaces-mb.parquet (over the cap) are left out; an SA1 whose Mesh Blocks with minutes have no
    persons takes the plain mean. Sorted by fid, then scenario and minutes, so one SA1 is one run of
    rows; row groups of 4,096 rows, whose fid statistics let the page read only the run it needs."""
    sa1s = Sa1s(O, persons)
    wt = {o["fid"]: sa1s.wt[i] for i, o in enumerate(O)}
    acc = defaultdict(lambda: [0.0, 0.0, 0.0, 0])  # (sa1, scenario, facility) -> sum w*m, sum w, sum m, n
    t = pq.read_table(here / "surfaces-mb.parquet")
    for fac, sc, fid, m in zip(*(t.column(c).to_pylist() for c in ["facility", "scenario", "fid", "minutes"])):
        a = acc[(sa1s.of[fid], sc, fac)]
        w = wt[fid]
        a[0] += w * m; a[1] += w; a[2] += m; a[3] += 1
    order = {s: k for k, s in enumerate(SIDS)}
    rows = sorted(((sa1, sc, fac, round(a[0] / a[1]) if a[1] else round(a[2] / a[3]))
                   for (sa1, sc, fac), a in acc.items()), key=lambda r: (r[0], order[r[1]], r[3], r[2]))
    pq.write_table(pa.table({"facility": pa.array([r[2] for r in rows], I16),
                             "scenario": pa.array([r[1] for r in rows]),
                             "fid": pa.array([r[0] for r in rows], pa.int32()),
                             "minutes": pa.array([r[3] for r in rows], I16)}),
                   here / "surfaces-sa1.parquet", compression="zstd", row_group_size=4096)
    return len(rows)


def write_csv(path, rows, cols):
    with open(path, "w") as f:
        f.write(",".join(["index", *cols]) + "\n")
        for j, r in enumerate(rows):
            vals = [f'"{(r[c] or "").replace(chr(34), chr(34) * 2)}"' if c == "name" else str(r[c]) for c in cols]
            f.write(",".join([str(j), *vals]) + "\n")


def file_info(here, name):
    p = here / name
    return {"rows": pq.ParquetFile(p).metadata.num_rows if name.endswith(".parquet") else None,
            "bytes": p.stat().st_size}


def scenario_stats(near):
    base = [n[0] for n in near["baseline"]]
    out = {}
    for sid in SIDS:
        v = np.array([n[0] for n in near[sid] if n[0] is not None])
        out[sid] = {"median": float(np.median(v)), "p95": float(np.percentile(v, 95)),
                    "origins_null": sum(1 for n in near[sid] if n[0] is None),
                    "changed_vs_baseline": sum(1 for a, n in zip(base, near[sid]) if a != n[0])}
    return out


def route_check(O, T, minutes, n=10, seed=7):
    """n random matrix cells routed again with /route, which must give the same minutes."""
    random.seed(seed)
    out = []
    tries = 0
    while len(out) < n and tries < 1000:
        tries += 1
        sid, i, j = random.choice(SIDS), random.randrange(len(O)), random.randrange(len(T))
        if minutes[sid][i][j] is None:
            continue
        s = next(x for x in SCENARIOS if x["id"] == sid)
        d = post("route", {"locations": [{"lat": O[i]["lat"], "lon": O[i]["lon"]},
                                         {"lat": T[j]["lat"], "lon": T[j]["lon"]}], "costing": "auto", **s["extra"]})
        r = to_minutes(d["trip"]["summary"]["time"])
        out.append({"scenario": sid, "fid": O[i]["fid"], "target": j, "matrix": minutes[sid][i][j],
                    "route": r, "match": r == minutes[sid][i][j]})
    return out


# ---- parts ----------------------------------------------------------------------------------
def part_hospital(here, O, sa1s, persons, rep, mem):
    H = facilities(O)
    print(f"hospital: {len(O)} origins, {len(H)} facilities (beyond the 50: "
          f"{[h['name'] for h in H[N_FACILITIES:]]})", flush=True)
    minutes, secs = run_matrix(O, H)
    near = {sid: [nearest(r) for r in minutes[sid]] for sid in SIDS}
    notes = Counter()
    nearest_tables(here, "nearest", O, sa1s, near, notes)
    fids = [o["fid"] for o in O]
    schema = pa.schema([("facility", I16), ("scenario", pa.string()), ("fid", pa.int32()), ("minutes", I16)])
    with pq.ParquetWriter(here / "surfaces-mb.parquet", schema, compression="zstd") as w:
        for j in range(len(H)):
            for sid in SIDS:
                keep = [(f, r[j]) for f, r in zip(fids, minutes[sid]) if r[j] is not None]
                if not keep:
                    continue
                w.write_table(pa.table({"facility": pa.array([j] * len(keep), I16),
                                        "scenario": pa.array([sid] * len(keep)),
                                        "fid": pa.array([k[0] for k in keep], pa.int32()),
                                        "minutes": pa.array([k[1] for k in keep], I16)}, schema=schema),
                            row_group_size=len(keep) + 1)
    write_surfaces_sa1(here, O, persons)
    write_csv(here / "facilities.csv", H, ["osm_id", "name", "lon", "lat"])
    files = {n: file_info(here, n) for n in ["nearest-mb.parquet", "nearest-sa1.parquet",
                                              "surfaces-mb.parquet", "surfaces-sa1.parquet", "facilities.csv"]}
    files["facilities.csv"]["rows"] = len(H)
    files["surfaces-mb.parquet"]["row_groups"] = pq.ParquetFile(here / "surfaces-mb.parquet").num_row_groups
    f = pq.ParquetFile(here / "surfaces-mb.parquet")
    k = next(g for g in range(f.num_row_groups) if f.metadata.row_group(g).column(0).statistics.min == 7)
    t = f.read_row_group(k)
    rep["hospital"] = {"run_seconds": secs, "facilities": len(H), "files": files,
                       "scenarios": scenario_stats(near), "sa1": dict(notes),
                       "route_check": route_check(O, H, minutes),
                       "row_group_check": {"row_group": k, "rows": t.num_rows,
                                           "facilities": sorted(set(t.column("facility").to_pylist())),
                                           "scenarios": sorted(set(t.column("scenario").to_pylist()))}}
    mem.step("hospital")
    return secs


def part_exit(here, O, sa1s, rep, mem):
    t0 = time.time()
    X = crossings()
    t_cross = round(time.time() - t0, 1)
    print(f"exit: {len(X)} crossings ({t_cross} s)", flush=True)
    minutes, secs = run_matrix(O, X)
    near = {sid: [nearest(r) for r in minutes[sid]] for sid in SIDS}
    notes = Counter()
    sa1_target = nearest_tables(here, "exit", O, sa1s, near, notes)
    write_csv(here / "exits.csv", X, ["osm_id", "name", "ref", "highway", "lon", "lat"])
    mem.step("exit matrix")

    # The route from each SA1's most-populated Mesh Block point to the SA1's crossing.
    t0 = time.time()
    jobs = [(s, sid) for sid in SIDS for s in sa1s.fids if sa1_target[sid][s][1] is not None]
    extra = {s["id"]: s["extra"] for s in SCENARIOS}

    def route(job):
        s, sid = job
        o, x = O[sa1s.rep[s]], X[sa1_target[sid][s][1]]
        try:
            d = post("route", {"locations": [{"lat": o["lat"], "lon": o["lon"]}, {"lat": x["lat"], "lon": x["lon"]}],
                               "costing": "auto", **extra[sid]})
        except urllib.error.HTTPError:
            return None
        line = shapely.LineString(decode6(d["trip"]["legs"][0]["shape"])).simplify(ROUTE_TOLERANCE)
        return ({"fid": s, "scenario": sid, "crossing": sa1_target[sid][s][1],
                 "minutes": to_minutes(d["trip"]["summary"]["time"])},
                [[round(x, 5), round(y, 5)] for x, y in line.coords])

    with ThreadPoolExecutor(WORKERS) as ex:
        found = [r for r in ex.map(route, jobs) if r]
    # One feature per distinct line: most SA1s take the same route in two or three scenarios.
    lines = {}
    for props, coords in found:
        lines.setdefault(json.dumps(coords), (coords, []))[1].append(props)
    feats = [{"type": "Feature", "properties": {"routes": routes}, "geometry": {"type": "LineString", "coordinates": coords}}
             for coords, routes in lines.values()]
    json.dump({"type": "FeatureCollection", "features": feats}, open(here / "exit-routes.geojson", "w"),
              separators=(",", ":"))
    t_routes = round(time.time() - t0, 1)
    files = {n: file_info(here, n) for n in ["exit-mb.parquet", "exit-sa1.parquet", "exits.csv", "exit-routes.geojson"]}
    files["exits.csv"]["rows"] = len(X)
    files["exit-routes.geojson"]["rows"] = len(feats)
    rep["exit"] = {"crossing_seconds": t_cross, "run_seconds": secs, "route_seconds": t_routes,
                   "crossings": len(X), "routes": len(found), "routes_missing": len(jobs) - len(found), "files": files,
                   "scenarios": scenario_stats(near), "sa1": dict(notes),
                   "route_check": route_check(O, X, minutes)}
    mem.step("exit routes")
    return secs


def part_rings(here, O, sa1s, rep, mem, sample=0):
    """rings-sa1.parquet: minutes from each SA1's most-populated Mesh Block point to every origin
    Mesh Block, one row group per SA1. A pair over the cap in every scenario has no row."""
    sids = [s for s in os.environ.get("TRAVEL_SCENARIOS", ",".join(SIDS)).split(",") if s] or SIDS
    S = [O[sa1s.rep[s]] for s in sa1s.fids]
    if sample:
        random.seed(11)
        idx = sorted(random.sample(range(len(S)), sample))
        t0 = time.time()
        minutes, secs = run_matrix([S[i] for i in idx], O, RING_CHUNK, ["baseline"], RING_TCHUNK)
        kept = sum(1 for r in minutes["baseline"] for m in r if m is not None)
        per = secs["baseline"] / sample
        est = {"sample_origins": sample, "targets": len(O), "baseline_seconds": secs["baseline"],
               "pairs_kept_in_sample": kept, "origins": len(S),
               "pairs_estimate_per_scenario": round(kept / sample * len(S)),
               "seconds_estimate_per_scenario": round(per * len(S)),
               "seconds_estimate_all": round(per * len(S) * len(SIDS))}
        mem.step("rings sample")
        print(json.dumps(est, indent=2))
        return est
    minutes, secs = run_matrix(S, O, RING_CHUNK, sids, RING_TCHUNK)
    ofid = [o["fid"] for o in O]
    cols = [f"minutes.{sid}" for sid in sids]
    schema = pa.schema([("origin", pa.int32()), ("fid", pa.int32()), *[(c, I16) for c in cols]])
    pairs = 0
    with pq.ParquetWriter(here / "rings-sa1.parquet", schema, compression="zstd") as w:
        for k, s in enumerate(sa1s.fids):
            keep = [i for i in range(len(O)) if any(minutes[sid][k][i] is not None for sid in sids)]
            pairs += len(keep)
            w.write_table(pa.table({"origin": pa.array([s] * len(keep), pa.int32()),
                                    "fid": pa.array([ofid[i] for i in keep], pa.int32()),
                                    **{f"minutes.{sid}": pa.array([minutes[sid][k][i] for i in keep], I16) for sid in sids}},
                                   schema=schema), row_group_size=len(keep) + 1)
    f = pq.ParquetFile(here / "rings-sa1.parquet")
    size = (here / "rings-sa1.parquet").stat().st_size
    with open(here / "rings-sa1.parquet", "rb") as fh:
        fh.seek(size - 8)
        footer = int.from_bytes(fh.read(4), "little")
    rep["rings"] = {"run_seconds": secs, "origins": len(S), "targets": len(O), "pairs": pairs,
                    "scenarios": sids, "files": {"rings-sa1.parquet": {"rows": f.metadata.num_rows, "bytes": size,
                                                                       "row_groups": f.num_row_groups,
                                                                       "footer_bytes": footer}}}
    mem.step("rings")
    return secs


# ---- main -----------------------------------------------------------------------------------
def main():
    if sys.argv[1:2] == ["--region-polygon"]:
        return region_polygon(sys.argv[2])
    if sys.argv[1:2] == ["--surfaces-sa1"] and len(sys.argv) == 3:
        here = Path(sys.argv[2]).resolve()
        O = origins()
        n = write_surfaces_sa1(here, O, mb_persons([o["code"] for o in O]))
        rp = here / "report.json"
        if rp.exists():
            rep = json.load(open(rp))
            rep.setdefault("hospital", {}).setdefault("files", {})["surfaces-sa1.parquet"] = file_info(here, "surfaces-sa1.parquet")
            json.dump(rep, open(rp, "w"), indent=2)
        return print(f"surfaces-sa1.parquet: {n} rows")
    if len(sys.argv) < 2 or sys.argv[1].startswith("-"):
        raise SystemExit(__doc__)
    here = Path(sys.argv[1]).resolve()
    here.mkdir(parents=True, exist_ok=True)
    parts = sys.argv[2:] or ["hospital", "exit", "rings"]
    if not set(parts) <= {"hospital", "exit", "rings", "rings-sample"}:
        raise SystemExit(__doc__)
    t_all = time.time()
    mem = Memory()
    O = origins()
    persons = mb_persons([o["code"] for o in O])
    sa1s = Sa1s(O, persons)
    print(f"origins {len(O)} Mesh Blocks in {len(sa1s.fids)} SA1s", flush=True)
    if parts == ["rings-sample"]:
        return part_rings(here, O, sa1s, {}, mem, sample=50)
    rp = here / "report.json"
    rep = json.load(open(rp)) if rp.exists() else {}
    for k in ["total_seconds", "run_seconds", "files", "scenarios", "route_check", "row_group_check", "sa1",
              "persons_total", "mb_with_no_persons"]:
        rep.pop(k, None)  # the layout of the runs before the parts
    rep["origins"] = {"mesh_blocks": len(O), "sa1s": len(sa1s.fids), "study": STUDY.name,
                      "persons_total": round(sum(persons.values())),
                      "mb_with_no_persons": sum(1 for w in sa1s.wt if w == 0)}
    status = post("status", {})
    digest = subprocess.run(["docker", "image", "inspect", IMAGE, "--format", "{{index .RepoDigests 0}}"],
                            capture_output=True, text=True, check=True).stdout.strip()
    osm_date = subprocess.run(["docker", "run", "--rm", "-v", f"{OSM_DIR}:/in:ro", OSMIUM,
                               "fileinfo", "-g", "header.option.timestamp", "/in/australia-latest.osm.pbf"],
                              capture_output=True, text=True, check=True).stdout.strip()
    mem.step("inputs")
    run_s = {}
    if "hospital" in parts:
        run_s["hospital"] = part_hospital(here, O, sa1s, persons, rep, mem)
    if "exit" in parts:
        run_s["exit"] = part_exit(here, O, sa1s, rep, mem)
    if "rings" in parts:
        run_s["rings"] = part_rings(here, O, sa1s, rep, mem)
    # scenarios.json keeps the run seconds of parts not run this time.
    sp = here / "scenarios.json"
    old = {s["id"]: s.get("run_seconds") for s in json.load(open(sp))} if sp.exists() else {}
    json.dump([{"id": s["id"], "label": s["label"], "closure_wkt": s["wkt"], "closure_form": s["form"],
                "osm_extract_date": osm_date, "valhalla_image": digest, "valhalla_version": status["version"],
                "cap_minutes": CAP_MIN,
                "run_seconds": {**(old.get(s["id"]) if isinstance(old.get(s["id"]), dict) else {}),
                                **{p: v[s["id"]] for p, v in run_s.items() if s["id"] in v}}}
               for s in SCENARIOS], open(sp, "w"), indent=2)
    rep.setdefault("memory", {}).update(mem.steps)
    rep.setdefault("total_seconds", {})
    if not isinstance(rep["total_seconds"], dict):
        rep["total_seconds"] = {}
    rep["total_seconds"]["+".join(parts)] = round(time.time() - t_all, 1)
    json.dump(rep, open(rp, "w"), indent=2)
    print(json.dumps({k: v for k, v in rep.items() if k in ("origins", "memory", "total_seconds")}, indent=2))


if __name__ == "__main__":
    main()
