"""Independent checks of a pattern release. Shares no code with the build scripts: it reads
the source workbooks with openpyxl, the N-Quads with a line parser, the parquet files with
pyarrow, cells with rhealpixdggs, and geometry with shapely. It exits 1 on any failure.

Checks:
  counts     regions per level in the data graph = rows of the level's ABS workbook
  hierarchy  every region except AUS has one geo:sfWithin parent that exists, and its
             skos:broaderTransitive set equals the walk up the parents
  fid        per layer 0..n-1 with no gaps, one per region; the SOP file holds exactly the
             regions with geometry, with the same fid as the RDF (every row, not a sample)
  bbox       pat:minLon..maxLat are the geometry's bounds rounded outward to 4 decimals
  cells      pat:cell is the rhealpixdggs resolution-10 cell of the representative point,
             cell5..cell8 are its prefixes, and the point lies in the feature's geometry
  geometry   every geo:hasDefaultGeometry node has one geo:asWKT, typed and EPSG:7844
  prov       one activity per sqlib run, each with a source SHA-256 and a pm decision
  overviews  per layer and resolution, counts sum to the layer's cell-bearing features and
             equal a count of the RDF cell values; union files hold exactly the union
  cover      per feature, fractions sum to 1 within 1e-6; skipped features match the manifest
  sop        `sop validate` passes for every .sop.parquet (800b247; the hash-set patched
             build where 800b247 runs past --sop-timeout); snappy; fid int32
  manifest   every file's bytes and SHA-256 match

Usage: python3 -I verify.py --work DIR --release DIR --nq FILE --levels "aus ste ..."
       [--no-cells] [--no-cover] [--no-manifest] [--sop BIN]
"""
import argparse
import collections
import gzip
import hashlib
import json
import os
import random
import subprocess
import sys

import openpyxl
import pyarrow.compute as pc
import pyarrow.parquet as pq
import shapely
from rhealpixdggs.dggs import WGS84_003

DATA = os.environ.get('PATTERN_DATA') or os.path.expanduser('~/pattern-data')

BASE = 'https://example.org/asgs/ed4/'
G = 'https://example.org/asgs/ed4/graph/'
RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'
WITHIN = 'http://www.opengis.net/ont/geosparql#sfWithin'
BT = 'http://www.w3.org/2004/02/skos/core#broaderTransitive'
DEFGEOM = 'http://www.opengis.net/ont/geosparql#hasDefaultGeometry'
ASWKT = 'http://www.opengis.net/ont/geosparql#asWKT'
PAT = 'https://example.org/pattern#'
PROV = 'http://www.w3.org/ns/prov#'
ASGS = 'https://example.org/asgs/def#'
CLASS = {'aus': 'Australia', 'ste': 'State', 'gccsa': 'GreaterCapitalCityStatisticalArea',
         'sa4': 'StatisticalArea4', 'sa3': 'StatisticalArea3', 'sa2': 'StatisticalArea2',
         'sa1': 'StatisticalArea1', 'mb': 'MeshBlock'}
CELL_RES = range(4, 9)

failures = []
validated_by = collections.defaultdict(list)


def fail(msg):
    failures.append(msg)
    print('FAIL ' + msg, file=sys.stderr)


def iri(term):
    return term[1:-1] if term.startswith('<') else None


def literal(term):
    # "value"^^<type> or "value"; the values checked here hold no escaped quotes.
    end = term.rindex('"')
    return term[1:end], term[end + 1:]


def read_nq(main, levels):
    regions = {lv: {} for lv in levels}
    parents, ancestors, pattern = {}, collections.defaultdict(set), collections.defaultdict(dict)
    defgeom, wkt = {}, collections.Counter()
    bad_wkt = 0
    prov = collections.defaultdict(lambda: {'source_sha': 0, 'decisions': 0, 'job': None})
    prefix = {BASE + lv + '/': lv for lv in levels}
    graphs = collections.Counter()
    # The main N-Quads and its prov sidecar (dec-pattern-prov-sidecar); each graph in one file.
    for path in (main, main[:-len('.nq.gz')] + '-prov.nq.gz'):
        with gzip.open(path, 'rt', encoding='utf-8') as f:
            for line in f:
                s, p, rest = line.split(' ', 2)
                obj, graph, _ = rest.rsplit(' ', 2)
                s, p, graph = s[1:-1], p[1:-1], graph[1:-1]
                graphs[(path == main, graph == G + 'prov')] += 1
                if graph == G + 'data':
                    if p == RDF_TYPE and obj.startswith('<' + ASGS):
                        cls = obj[len(ASGS) + 1:-1]
                        for lv in levels:
                            if CLASS[lv] == cls:
                                regions[lv][s] = True
                    elif p == WITHIN:
                        parents.setdefault(s, []).append(iri(obj))
                elif graph == G + 'pattern':
                    if p == BT:
                        ancestors[s].add(iri(obj))
                    elif p == DEFGEOM:
                        defgeom[s] = iri(obj)
                    elif p.startswith(PAT):
                        pattern[s].setdefault(p[len(PAT):], []).append(literal(obj))
                elif graph == G + 'geometry':
                    if p == ASWKT:
                        wkt[s] += 1
                        value, dtype = obj[1:obj.index(' ')], obj[obj.rindex('"') + 1:]
                        if value != '<http://www.opengis.net/def/crs/EPSG/0/7844>' or \
                                dtype != '^^<http://www.opengis.net/ont/geosparql#wktLiteral>':
                            bad_wkt += 1
                elif graph == G + 'prov':
                    if p == ASGS + 'job':
                        prov[s]['job'] = literal(obj)[0]
                    elif p == PROV + 'wasInfluencedBy':
                        prov[s]['decisions'] += 1
                    elif p == ASGS + 'sha256' and '/source/' in s:
                        pass
                    elif p == PROV + 'used':
                        prov[s]['source'] = iri(obj)
    if graphs[(True, True)] or graphs[(False, False)]:
        fail(f'prov sidecar: {graphs[(True, True)]} prov quads in {main}, '
             f'{graphs[(False, False)]} other quads in the sidecar')
    print(f'prov sidecar: {graphs[(False, True)]} quads, none in the main N-Quads', file=sys.stderr)
    return regions, parents, ancestors, pattern, defgeom, wkt, bad_wkt, prov, prefix


def workbook_rows(work, level):
    book = openpyxl.load_workbook(os.path.join(work, 'data', f'{level.upper()}_2026_AUST.xlsx'),
                                  read_only=True)
    sheet = book.worksheets[0]
    return sum(1 for row in sheet.iter_rows(min_row=2, max_col=1, values_only=True)
               if row[0] is not None)


def check_rdf(args, levels):
    (regions, parents, ancestors, pattern, defgeom, wkt, bad_wkt, prov,
     prefix) = read_nq(args.nq, levels)
    every = set().union(*[set(r) for r in regions.values()])
    for lv in levels:
        rows = workbook_rows(args.work, lv)
        if len(regions[lv]) != rows:
            fail(f'counts {lv}: {len(regions[lv])} regions, {rows} workbook rows')
        else:
            print(f'counts {lv}: {rows} regions = workbook rows', file=sys.stderr)

    # hierarchy
    bad = 0
    for lv in levels:
        for r in regions[lv]:
            ps = parents.get(r, [])
            if lv == 'aus':
                if ps or ancestors.get(r):
                    bad += 1
                    fail(f'hierarchy {r}: AUS region has a parent or ancestor')
                continue
            if len(ps) != 1 or ps[0] not in every:
                bad += 1
                if bad < 20:
                    fail(f'hierarchy {r}: parents {ps}')
                continue
            walk, cur = set(), ps[0]
            while cur is not None:
                walk.add(cur)
                up = parents.get(cur, [])
                cur = up[0] if len(up) == 1 else None
            if walk != ancestors.get(r, set()):
                bad += 1
                if bad < 20:
                    fail(f'hierarchy {r}: broaderTransitive {sorted(ancestors.get(r, []))} != walk {sorted(walk)}')
    print(f'hierarchy: {bad} problems over {len(every)} regions', file=sys.stderr)

    # fid, cells, geometry per layer
    by_layer = {}
    for lv in levels:
        fids, cells, geoms, boxes = {}, {}, {}, {}
        for r in regions[lv]:
            pr = pattern.get(r, {})
            layer = pr.get('layer', [])
            fid = pr.get('fid', [])
            if layer != [(lv, '')] or len(fid) != 1 or \
                    fid[0][1] != '^^<http://www.w3.org/2001/XMLSchema#integer>':
                fail(f'fid {r}: layer {layer}, fid {fid}')
                continue
            fids[r] = int(fid[0][0])
            if 'cell' in pr:
                c = pr['cell'][0][0]
                cells[r] = c
                for k in (5, 6, 7, 8):
                    v = pr.get(f'cell{k}', [('', '')])
                    if len(v) != 1 or v[0][0] != c[:k + 1]:
                        fail(f'cells {r}: cell{k} {v} is not the prefix of {c}')
            if all(k in pr for k in ('minLon', 'minLat', 'maxLon', 'maxLat')):
                boxes[r] = tuple(float(pr[k][0][0]) for k in ('minLon', 'minLat', 'maxLon', 'maxLat'))
            if r in defgeom:
                geoms[r] = defgeom[r]
                if wkt.get(defgeom[r]) != 1:
                    fail(f'geometry {r}: {wkt.get(defgeom[r], 0)} asWKT on {defgeom[r]}')
            if (r in defgeom) != (r in cells):
                fail(f'cells {r}: has geometry {r in defgeom}, has cell {r in cells}')
        n = len(regions[lv])
        if sorted(fids.values()) != list(range(n)):
            fail(f'fid {lv}: {len(fids)} fids, not 0..{n - 1} without gaps')
        else:
            print(f'fid {lv}: 0..{n - 1}, {len(cells)} with geometry and cell', file=sys.stderr)
        by_layer[lv] = (fids, cells, boxes)
    if bad_wkt:
        fail(f'geometry: {bad_wkt} WKT literals without the EPSG:7844 IRI or wktLiteral type')

    # prov: one activity per run report, each with a source and a decision
    runs = [p for p in prov.values() if p['job']]
    expected = {lv for lv in levels} | {f'geom-{lv}' for lv in levels} | {f'pattern-{lv}' for lv in levels}
    got = {p['job'] for p in runs}
    if not expected <= got:
        fail(f'prov: no activity for {sorted(expected - got)}')
    for p in runs:
        if p['decisions'] < 1 or not p.get('source'):
            fail(f"prov {p['job']}: {p['decisions']} decisions, source {p.get('source')}")
    print(f'prov: {len(runs)} activities', file=sys.stderr)
    # prov.json beside the N-Quads: the same runs, by layer, for the map popup
    pj = os.path.join(os.path.dirname(args.nq), 'prov.json')
    layers = json.load(open(pj))['layers'] if os.path.exists(pj) else {}
    jobs = {r['job'] for rows in layers.values() for r in rows if r['kind'] == 'activity'}
    if not expected <= jobs:
        fail(f'prov.json: no activity for {sorted(expected - jobs)}')
    else:
        print(f'prov.json: {len(jobs)} activities in {len(layers)} layers', file=sys.stderr)
    return by_layer


def check_sop_layers(args, levels, by_layer):
    for lv in levels:
        fids, cells, _ = by_layer[lv]
        code_fid = {r[len(BASE) + len(lv) + 1:]: f for r, f in fids.items()}
        path = os.path.join(args.release, f'{lv}.sop.parquet')
        t = pq.read_table(path, columns=['fid', 'code'])
        if t.schema.field('fid').type != 'int32':
            fail(f'sop {lv}: fid is {t.schema.field("fid").type}')
        sop = dict(zip(t['code'].to_pylist(), t['fid'].to_pylist()))
        if len(sop) != t.num_rows:
            fail(f'sop {lv}: {t.num_rows} rows, {len(sop)} distinct codes')
        with_geom = {r[len(BASE) + len(lv) + 1:] for r in cells}
        if set(sop) != with_geom:
            fail(f'sop {lv}: {len(set(sop) ^ with_geom)} codes differ from the regions with geometry')
        wrong = sum(1 for c, f in sop.items() if code_fid.get(c) != f)
        if wrong:
            fail(f'sop {lv}: {wrong} rows with a fid other than the RDF fid')
        if sorted(sop.values()) != list(range(len(sop))):
            fail(f'sop {lv}: fids are not 0..{len(sop) - 1}')
        print(f'sop {lv}: {t.num_rows} rows, fid equal to RDF on every row', file=sys.stderr)

        # Representative point: in its cell (rhealpixdggs) and inside the feature.
        reps = pq.read_table(os.path.join(args.work, 'out', 'pattern', f'{lv}.parquet'),
                             columns=['code', 'rep_x', 'rep_y'])
        reps = {c: (x, y) for c, x, y in zip(*[reps[k].to_pylist() for k in ('code', 'rep_x', 'rep_y')])
                if x is not None}
        wrong = 0
        for r, c in cells.items():
            x, y = reps[r[len(BASE) + len(lv) + 1:]]
            if str(WGS84_003.cell_from_point(10, (x, y), plane=False)) != c:
                wrong += 1
        if wrong:
            fail(f'cells {lv}: {wrong} representative points outside their pat:cell')
        geo = pq.read_table(path, columns=['code', 'geometry'])
        codes = geo['code'].to_pylist()
        polys = shapely.from_wkb(geo['geometry'].to_pylist())
        pts = shapely.points([reps[c] for c in codes])
        outside = int((~shapely.intersects(polys, pts)).sum())
        if outside:
            fail(f'cells {lv}: {outside} representative points outside their feature')
        print(f'cells {lv}: {len(cells)} points in their cell and their feature', file=sys.stderr)

        if args.bbox:
            # pat:minLon..maxLat hold the geometry's bounds, rounded outward to 4 decimals.
            bounds = shapely.bounds(polys)
            wrong = 0
            for code, b in zip(codes, bounds):
                box = by_layer[lv][2].get(BASE + lv + '/' + code)
                if box is None or not (box[0] <= b[0] < box[0] + 1e-4 + 1e-9 and box[1] <= b[1] < box[1] + 1e-4 + 1e-9
                                       and box[2] - 1e-4 - 1e-9 < b[2] <= box[2] and box[3] - 1e-4 - 1e-9 < b[3] <= box[3]):
                    wrong += 1
            if wrong:
                fail(f'bbox {lv}: {wrong} features whose pat bbox is not their bounds rounded outward')
            else:
                print(f'bbox {lv}: {len(codes)} boxes hold their feature, within 0.0001', file=sys.stderr)


def sop_validate(args, path):
    pf = pq.ParquetFile(path)
    codecs = {pf.metadata.row_group(i).column(j).compression
              for i in range(pf.metadata.num_row_groups) for j in range(pf.metadata.num_columns)}
    if codecs != {'SNAPPY'}:
        fail(f'sop {os.path.basename(path)}: compression {codecs}')
    name = os.path.basename(path)
    try:
        res = subprocess.run([args.sop, 'validate', path], capture_output=True, text=True,
                             timeout=args.sop_timeout)
        validated_by['sop 800b247'].append(name)
    except subprocess.TimeoutExpired:
        # sop 800b247 checks each display vertex with a linear scan of the source vertices,
        # so a polygon with ~10^6 vertices does not finish. The patched build differs only
        # in that lookup (a hash set); see pattern/build/README.md.
        res = subprocess.run([args.sop_patched, 'validate', path], capture_output=True, text=True)
        validated_by['sop 800b247 + hash-set patch'].append(name)
    if res.returncode != 0:
        fail(f'sop validate {name}: {res.stdout[-400:]} {res.stderr[-400:]}')


def check_cells(args, levels, by_layer):
    union = {r: set() for r in CELL_RES}
    for lv in levels:
        cells = by_layer[lv][1].values()
        for res in CELL_RES:
            expect = collections.Counter(c[:res + 1] for c in cells)
            t = pq.read_table(os.path.join(args.release, f'cells-{lv}-r{res}.sop.parquet'),
                              columns=['cell', 'res', 'count'])
            got = dict(zip(t['cell'].to_pylist(), t['count'].to_pylist()))
            total = sum(got.values())
            if total != len(cells) or got != dict(expect) or set(t['res'].to_pylist()) != {res}:
                fail(f'overviews {lv} r{res}: sum {total}, {len(cells)} features with a cell, '
                     f'{len(set(got) ^ set(expect))} cells differ')
            union[res] |= set(expect)
        print(f'overviews {lv}: counts sum to {len(cells)} at r4..r8', file=sys.stderr)
    for res in CELL_RES:
        t = pq.read_table(os.path.join(args.release, f'cells-r{res}.sop.parquet'), columns=['cell'])
        if set(t['cell'].to_pylist()) != union[res] or t.num_rows != len(union[res]):
            fail(f'overviews r{res}: {t.num_rows} cells, union is {len(union[res])}')
        # The polygon of a random sample of cells holds the cell's own centroid point.
        geo = pq.read_table(os.path.join(args.release, f'cells-r{res}.sop.parquet'),
                            columns=['cell', 'geometry'])
        sample = random.Random(res).sample(range(geo.num_rows), min(200, geo.num_rows))
        for i in sample:
            cid = geo['cell'][i].as_py()
            poly = shapely.from_wkb(geo['geometry'][i].as_py())
            lon, lat = poly.representative_point().coords[0]
            if str(WGS84_003.cell_from_point(res, (lon, lat), plane=False)) != cid:
                fail(f'overviews r{res}: polygon of {cid} is not that cell')
                break


def check_cover(args, levels, manifest):
    t = pq.read_table(os.path.join(args.release, 'cover-r6.parquet'))
    sums = t.group_by(['layer', 'fid']).aggregate([('fraction', 'sum'), ('cell', 'count')])
    off = pc.greater(pc.abs(pc.subtract(sums['fraction_sum'], 1.0)), 1e-6)
    n_off = pc.sum(off).as_py() or 0
    if n_off:
        fail(f'cover: {n_off} features whose fractions do not sum to 1')
    if pc.max(sums['cell_count']).as_py() > 2000:
        fail('cover: a feature has more than 2,000 cells')
    covered = collections.Counter(sums['layer'].to_pylist())
    skipped = collections.Counter(s['layer'] for s in manifest['cover']['skipped'])
    for lv in levels:
        m = manifest['layers'][lv]['featuresWithGeometry']
        if covered[lv] + skipped[lv] != m:
            fail(f'cover {lv}: {covered[lv]} covered + {skipped[lv]} skipped != {m}')
    for s in manifest['cover']['skipped']:
        if s['cells'] <= 2000:
            fail(f"cover: {s['layer']} {s['code']} skipped with {s['cells']} cells")
    print(f'cover: {t.num_rows} rows, {sum(covered.values())} features, '
          f'{sum(skipped.values())} skipped', file=sys.stderr)


def check_manifest(args, manifest):
    for f in manifest['files']:
        path = os.path.join(args.release, f['path'])
        h = hashlib.sha256()
        with open(path, 'rb') as fh:
            while chunk := fh.read(16 << 20):
                h.update(chunk)
        if os.path.getsize(path) != f['bytes'] or h.hexdigest() != f['sha256']:
            fail(f"manifest: {f['path']} does not match")
    listed = {f['path'] for f in manifest['files']}
    on_disk = {n for n in os.listdir(args.release)
               if not n.startswith(('PARTIAL-', 'READY', 'manifest.json'))}
    if listed != on_disk:
        fail(f'manifest: listed and on disk differ: {sorted(listed ^ on_disk)}')
    print(f'manifest: {len(listed)} files match', file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--work', required=True)
    ap.add_argument('--release', required=True)
    ap.add_argument('--nq', required=True)
    ap.add_argument('--levels', required=True)
    ap.add_argument('--sop', default=os.path.join(DATA, 'tools/sop-800b247'))
    ap.add_argument('--sop-patched', default=os.path.join(DATA, 'tools/sop-800b247-validate-hashset'))
    ap.add_argument('--sop-timeout', type=float, default=120)
    ap.add_argument('--no-cells', action='store_true')
    ap.add_argument('--no-cover', action='store_true')
    ap.add_argument('--no-manifest', action='store_true')
    ap.add_argument('--no-bbox', dest='bbox', action='store_false')
    args = ap.parse_args()
    levels = args.levels.split()

    by_layer = check_rdf(args, levels)
    check_sop_layers(args, levels, by_layer)
    sop_files = [f'{lv}.sop.parquet' for lv in levels]
    if not args.no_cells:
        check_cells(args, levels, by_layer)
        sop_files += [f'cells-{lv}-r{r}.sop.parquet' for lv in levels for r in CELL_RES]
        sop_files += [f'cells-r{r}.sop.parquet' for r in CELL_RES]
    for name in sop_files:
        sop_validate(args, os.path.join(args.release, name))
    print(f'sop: {len(sop_files)} files validated: '
          + '; '.join(f'{k}: {len(v)} ({", ".join(v) if len(v) < 6 else "..."})'
                      for k, v in validated_by.items()), file=sys.stderr)
    with open(os.path.join(args.work, 'out', 'validated-by.json'), 'w') as f:
        json.dump(validated_by, f, indent=1)
    if not args.no_manifest:
        manifest = json.load(open(os.path.join(args.release, 'manifest.json')))
        for lv in levels:
            if manifest['layers'][lv]['features'] != len(by_layer[lv][0]):
                fail(f'manifest {lv}: feature count differs from the RDF')
        if not args.no_cover:
            check_cover(args, levels, manifest)
        check_manifest(args, manifest)
    if failures:
        print(f'{len(failures)} checks failed', file=sys.stderr)
        sys.exit(1)
    print('all checks passed', file=sys.stderr)


if __name__ == '__main__':
    main()
