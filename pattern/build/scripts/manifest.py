"""Write manifest.json for a pattern release: every file with bytes, SHA-256 and parquet codec,
feature counts and fid range per layer, the fid Hilbert bounds, cell and cover summaries,
the tool versions and commits, and the time of each step.

Usage: python3 -I manifest.py --work DIR --release DIR --release-id ID --sqlib DIR --sop BIN --repo DIR
       [--steps-only]   (refresh only "steps" and "tools.sop.validatedBy" after the verifier)
"""
import argparse
import datetime
import hashlib
import json
import os
import subprocess
from importlib.metadata import version

import pyarrow.parquet as pq

LEVELS = ['aus', 'ste', 'gccsa', 'sa4', 'sa3', 'sa2', 'sa1', 'mb']
GRAPHS = ['data', 'vocab', 'prov', 'geometry', 'pattern']


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while chunk := f.read(16 << 20):
            h.update(chunk)
    return h.hexdigest()


def git(path, *args):
    out = subprocess.run(['git', '-C', path, *args], capture_output=True, text=True).stdout.strip()
    # The tool image keeps no .git for sqlib or sop; it writes the commit to <path>/COMMIT.
    commit = os.path.join(path, 'COMMIT')
    if not out and args == ('rev-parse', 'HEAD') and os.path.exists(commit):
        out = open(commit).read().strip()
    return out


def steps(work):
    with open(os.path.join(work, 'out', 'steps.jsonl')) as f:
        return [json.loads(line) for line in f]


def main():
    ap = argparse.ArgumentParser()
    for a in ('--work', '--release', '--release-id', '--sqlib', '--sop', '--sop-patched', '--repo'):
        ap.add_argument(a)
    ap.add_argument('--steps-only', action='store_true')
    args = ap.parse_args()
    out = os.path.join(args.release, 'manifest.json')
    if args.steps_only:
        m = json.load(open(out))
        m['steps'] = steps(args.work)
        validated = os.path.join(args.work, 'out', 'validated-by.json')
        if os.path.exists(validated):
            m['tools']['sop']['validatedBy'] = json.load(open(validated))
        json.dump(m, open(out, 'w'), indent=1, ensure_ascii=False)
        return

    pattern = os.path.join(args.work, 'out', 'pattern')
    feats = {lv: json.load(open(os.path.join(pattern, f'{lv}.json'))) for lv in LEVELS}
    cells = json.load(open(os.path.join(pattern, 'cells.json')))
    cover = json.load(open(os.path.join(pattern, 'cover.json')))

    layers = {}
    for lv in LEVELS:
        f = feats[lv]
        sop = pq.ParquetFile(os.path.join(args.release, f'{lv}.sop.parquet'))
        geo = json.loads(sop.metadata.metadata[b'geo'])
        col = geo['primary_column']
        layers[lv] = {
            'file': f'{lv}.sop.parquet',
            'features': f['features'],
            'featuresWithGeometry': f['featuresWithGeometry'],
            'fid': {'min': 0, 'max': f['features'] - 1, 'maxWithGeometry': f['featuresWithGeometry'] - 1},
            'extent': geo['columns'][col].get('bbox'),
            'geometryColumn': col,
            'crs': 'EPSG:4326',
            'cellOverviews': {str(r): f'cells-{lv}-r{r}.sop.parquet' for r in range(4, 9)},
            # Full-resolution polygons in fid order, row groups of 1,000 (scripts/downloads.py).
            'download': f'{lv}.parquet' if os.path.exists(os.path.join(args.release, f'{lv}.parquet')) else None,
            'cellCounts': cells[lv],
        }

    files = []
    for name in sorted(os.listdir(args.release)):
        if name.startswith(('PARTIAL-', 'READY')) or name == 'manifest.json':
            continue
        path = os.path.join(args.release, name)
        entry = {'path': name, 'bytes': os.path.getsize(path), 'sha256': sha256(path)}
        if name.endswith('.parquet'):
            md = pq.ParquetFile(path).metadata
            entry['rows'] = md.num_rows
            entry['rowGroups'] = md.num_row_groups
            entry['compression'] = sorted({md.row_group(i).column(j).compression
                                           for i in range(md.num_row_groups)
                                           for j in range(md.num_columns)})
        files.append(entry)

    sqlib_duckdb = json.load(open(os.path.join(args.sqlib, 'node_modules', '@duckdb', 'node-api', 'package.json'))) \
        if os.path.exists(os.path.join(args.sqlib, 'node_modules', '@duckdb', 'node-api', 'package.json')) else None
    sop_src = os.path.join(os.path.dirname(args.sop), 'sop-src')
    validated = os.path.join(args.work, 'out', 'validated-by.json')
    manifest = {
        'release': args.release_id,
        'created': datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'package': 'urn:pm:spatial-kg-pattern:asgs-pattern-build',
        'source': 'ABS ASGS Edition 4 (July 2026 - June 2031), CC BY 4.0',
        'sources': json.load(open(os.path.join(args.work, 'data', 'sources.json')))['files'],
        'fidHilbert': {'function': 'DuckDB spatial ST_Hilbert of the bbox centre; rank 0-based, ties by code; '
                                   'regions without geometry last, by code',
                       'bounds': feats['aus']['bounds'], 'crs': 'EPSG:7844 lon/lat'},
        'dggs': {'name': 'rHEALPix', 'library': 'rhealpixdggs', 'grid': 'WGS84_003 (WGS84 ellipsoid, N_side 3)',
                 'point': 'ST_PointOnSurface', 'cellResolution': feats['aus']['cellResolution'],
                 'prefixes': [5, 6, 7, 8]},
        'layers': layers,
        'cells': {str(r): {'file': f'cells-r{r}.sop.parquet', 'cells': cells['all'][str(r)]['cells']}
                  for r in range(4, 9)},
        'cover': {'file': 'cover-r6.parquet', **cover},
        'rdf': {'file': 'asgs-pattern.nq.gz',
                'graphs': {g: f'https://example.org/asgs/ed4/graph/{g}' for g in GRAPHS if g != 'prov'}},
        # The prov graph is kept out of the KG (dec-pattern-prov-sidecar): N-Quads for any store,
        # and its rows by layer for the map popup.
        'provenance': {'nquads': 'asgs-pattern-prov.nq.gz', 'json': 'prov.json',
                       'graph': 'https://example.org/asgs/ed4/graph/prov'},
        'files': files,
        'tools': {
            'sqlib': {'repository': 'https://github.com/recalcitrantsupplant/sqlib',
                      'commit': git(args.sqlib, 'rev-parse', 'HEAD'),
                      'duckdb': sqlib_duckdb and sqlib_duckdb.get('version')},
            'sop': {'repository': 'https://github.com/Esri/spatially-optimized-parquet',
                    'commit': git(sop_src, 'rev-parse', 'HEAD'),
                    'version': subprocess.run([args.sop, '--version'], capture_output=True,
                                              text=True).stdout.strip(),
                    'binarySha256': sha256(args.sop),
                    'validatePatched': {'binary': os.path.basename(args.sop_patched or ''),
                                        'binarySha256': sha256(args.sop_patched) if args.sop_patched else None,
                                        'patch': 'pattern/build/sop-validate-hashset.patch: the XZ validator looks '
                                                 'display vertices up in a hash set instead of a linear scan'},
                    'validatedBy': json.load(open(validated)) if os.path.exists(validated) else None},
            'rhealpixdggs': version('rhealpixdggs'),
            'duckdb': version('duckdb'),
            'shapely': version('shapely'),
            'pyproj': version('pyproj'),
            'pyarrow': version('pyarrow'),
            'asgs-rdf': {'repository': git(args.repo, 'remote', 'get-url', 'origin'),
                         'commit': git(args.repo, 'rev-parse', 'HEAD')},
        },
        'steps': steps(args.work),
    }
    with open(out, 'w') as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main()
