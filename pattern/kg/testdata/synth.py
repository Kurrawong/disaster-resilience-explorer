"""TEST DATA ONLY. Synthesise the pattern graph for AUS to SA1 from the repo's
dist/asgs-ed4.nq.gz and the ABS GeoPackage, so the index and queries can be
built before pattern-build's release exists. Not the release: fids, cells and
geometry node IRIs here are this script's own, and every pattern triple sits
in the graph <https://example.org/asgs/ed4/graph/pattern-test>.

  python synth.py <asgs-ed4.nq.gz> <asgs.gpkg> <out.nq.gz> [mb]

With "mb", Mesh Blocks are added too. The repo's RDF has none, so their base
triples (class asgs:MeshBlock, code as label, parent SA1, change label, area)
come from the GeoPackage, as pattern-build's jobs/mb.sql makes them from the
allocation file, in the graph <https://example.org/asgs/ed4/graph/data-test>.

Writes the input quads unchanged, then per feature: pat:fid (Hilbert rank of
the bbox centre within its layer), pat:layer, skos:broaderTransitive (closure
of geo:sfWithin), pat:cell (rHEALPix resolution 10 of a point on the
feature), pat:cell5..pat:cell8 (its prefixes) and geo:hasDefaultGeometry to a
node with the full geometry as GDA2020 WKT in EPSG axis order (lat lon),
coordinates rounded to 7 places.
"""
import gzip, sqlite3, struct, sys, re
from collections import defaultdict
import shapely, shapely.wkb, shapely.ops
from rhealpixdggs.dggs import WGS84_003

SRC, GPKG, OUT = sys.argv[1:4]
WITH_MB = sys.argv[4:5] == ["mb"]
B = "https://example.org/asgs/ed4/"
G = f"<{B}graph/pattern-test>"
GEOG = f"<{B}graph/geometry-test>"
PAT = "https://example.org/pattern#"
XSD_INT = "<http://www.w3.org/2001/XMLSchema#integer>"
LAYERS = [("aus", "AUS", "AUS_CODE_2026"), ("ste", "STE", "STATE_CODE_2026"),
          ("gccsa", "GCCSA", "GCCSA_CODE_2026"), ("sa4", "SA4", "SA4_CODE_2026"),
          ("sa3", "SA3", "SA3_CODE_2026"), ("sa2", "SA2", "SA2_CODE_2026"),
          ("sa1", "SA1", "SA1_CODE_2026")] + ([("mb", "MB", "MB_CODE_2026")] if WITH_MB else [])
WITHIN = "<http://www.opengis.net/ont/geosparql#sfWithin>"

def hilbert(n, x, y):
    d, s = 0, n // 2
    while s > 0:
        rx = 1 if x & s else 0
        ry = 1 if y & s else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                x, y = n - 1 - x, n - 1 - y
            x, y = y, x
        s //= 2
    return d

def gpkg_geom(blob):
    flags = blob[3]
    env = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 7]
    return shapely.wkb.loads(bytes(blob[8 + env:]))

parent = {}
out = gzip.open(OUT, "wt", compresslevel=3)
with gzip.open(SRC, "rt") as f:
    for line in f:
        out.write(line)
        if WITHIN in line:
            s, _, o = line.split(" ", 3)[:3]
            parent[s] = o

con = sqlite3.connect(GPKG)
if WITH_MB:
    D = f"<{B}graph/data-test>"
    for code, sa1, label, area in con.execute(
            "select MB_CODE_2026, SA1_CODE_2026, CHANGE_LABEL_2026, AREA_ALBERS_SQKM from MB_2026_AUST_GDA2020"):
        iri = f"<{B}mb/{code}>"
        parent[iri] = f"<{B}sa1/{sa1}>"
        out.write(f"{iri} <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://www.opengis.net/ont/geosparql#Feature> {D} .\n"
                  f"{iri} <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://example.org/asgs/def#MeshBlock> {D} .\n"
                  f'{iri} <http://purl.org/dc/terms/identifier> "{code}" {D} .\n'
                  f'{iri} <http://www.w3.org/2000/01/rdf-schema#label> "{code}" {D} .\n'
                  f"{iri} {WITHIN} {parent[iri]} {D} .\n"
                  f'{iri} <https://example.org/asgs/def#changeLabel> "{label}" {D} .\n'
                  + (f'{iri} <https://example.org/asgs/def#areaAlbersSqKm> "{area:.4f}"^^<http://www.w3.org/2001/XMLSchema#decimal> {D} .\n'
                     if area is not None else ""))
for key, table, codecol in LAYERS:
    rows = con.execute(f"select {codecol}, geom from {table}_2026_AUST_GDA2020").fetchall()
    feats = []
    for code, blob in rows:
        if blob is None:
            continue
        g = gpkg_geom(blob)
        if g.is_empty:
            continue
        feats.append((code, g))
    minx = min(g.bounds[0] for _, g in feats); maxx = max(g.bounds[2] for _, g in feats)
    miny = min(g.bounds[1] for _, g in feats); maxy = max(g.bounds[3] for _, g in feats)
    n = 1 << 16
    def h(g):
        b = g.bounds
        cx = ((b[0] + b[2]) / 2 - minx) / max(maxx - minx, 1e-9)
        cy = ((b[1] + b[3]) / 2 - miny) / max(maxy - miny, 1e-9)
        return hilbert(n, min(n - 1, int(cx * n)), min(n - 1, int(cy * n)))
    feats.sort(key=lambda f: (h(f[1]), f[0]))
    for fid, (code, g) in enumerate(feats, start=1):
        iri = f"<{B}{key}/{code}>"
        p = g.representative_point()
        cell = str(WGS84_003.cell_from_point(10, (p.x, p.y), plane=False))
        geom = f"<{B}{key}/{code}/geometry>"
        q = [(iri, f"<{PAT}fid>", f'"{fid}"^^{XSD_INT}', G),
             (iri, f"<{PAT}layer>", f'"{key}"', G),
             (iri, f"<{PAT}cell>", f'"{cell}"', G)]
        for r in (5, 6, 7, 8):
            q.append((iri, f"<{PAT}cell{r}>", f'"{cell[:r + 1]}"', G))
        a = parent.get(iri)
        while a:
            q.append((iri, "<http://www.w3.org/2004/02/skos/core#broaderTransitive>", a, G))
            a = parent.get(a)
        q.append((iri, "<http://www.opengis.net/ont/geosparql#hasDefaultGeometry>", geom, G))
        # EPSG:7844 axis order is lat, lon: swap, as GeoSPARQL requires.
        wkt = shapely.to_wkt(shapely.ops.transform(lambda x, y: (y, x), g), rounding_precision=7, trim=True)
        q.append((geom, "<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>", "<http://www.opengis.net/ont/geosparql#Geometry>", GEOG))
        q.append((geom, "<http://www.opengis.net/ont/geosparql#asWKT>",
                  f'"<http://www.opengis.net/def/crs/EPSG/0/7844> {wkt}"^^<http://www.opengis.net/ont/geosparql#wktLiteral>', GEOG))
        out.write("".join(f"{s} {p_} {o} {gr} .\n" for s, p_, o, gr in q))
    print(key, len(feats), file=sys.stderr, flush=True)
out.close()
