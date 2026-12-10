"""Write the extra files of the Area Brief map from a finished pattern release. The boundaries come
from the release's SOP files; this writes the rHEALPix cell tiles and the manifest.

    python3 -I stacks.py <release dir> <out dir> <step> ...

Steps, in order:
  tilesin   GeoJSONSeq of the cells and the SA1 and Mesh Block overviews, for tippecanoe
  manifest  stacks.json: every file with bytes, the zoom bands, the settings

build.sh runs tippecanoe between these steps. The display GeoParquet, FlatGeobuf, boundary tiles
and MLT steps are in git history before decision lock-maplibre-sop.
"""
import hashlib
import json
import os
import subprocess
import sys
import time

import pyarrow as pa
import pyarrow.parquet as pq
import shapely

# Boundaries the map draws, and the MapLibre zoom from which each is drawn.
LAYERS = {'ste': 0, 'sa4': 0, 'sa3': 0, 'sa2': 0, 'sa1': 7, 'mb': 9}
# rHEALPix resolution of the cells drawn at each MapLibre zoom: [zoom from, zoom to), resolution.
# The finest whose cells are at least about 6 px across (pattern/web layer-registry.ts).
CELL_BANDS = [(0, 3, 5), (3, 5, 6), (5, 7, 7), (7, 24, 8)]
OVERVIEW_LAYERS = ['sa1', 'mb']
CELL_TILE_MAXZOOM = 10


def log(msg):
    print(f'stacks: {msg}', file=sys.stderr, flush=True)


def step_tilesin(rel, out):
    os.makedirs(os.path.join(out, 'work'), exist_ok=True)
    # Cells: every cell of each resolution, and the per-layer overviews with counts, each feature
    # only in the tile zooms of its band.
    with open(os.path.join(out, 'work', 'tiles-cells.geojsonl.tmp'), 'w') as f:
        for z0, z1, res in CELL_BANDS:
            sources = [('cells', f'cells-r{res}.sop.parquet')] + [(f'ov-{lv}', f'cells-{lv}-r{res}.sop.parquet') for lv in OVERVIEW_LAYERS]
            for layer, file in sources:
                cols = ['cell', 'geometry'] + (['count'] if layer.startswith('ov-') else [])
                t = pq.read_table(os.path.join(rel, file), columns=cols)
                geoms = shapely.from_wkb(t.column('geometry').to_numpy(zero_copy_only=False))
                cells = t.column('cell').to_pylist()
                counts = t.column('count').to_pylist() if 'count' in cols else None
                for i, g in enumerate(geoms):
                    props = {'cell': cells[i], 'res': res}
                    if counts:
                        props['count'] = int(counts[i])
                    # The last band's tiles stop at CELL_TILE_MAXZOOM; MapLibre overzooms them.
                    tip = {'layer': layer, 'minzoom': z0, 'maxzoom': z1 - 1 if z1 < 24 else CELL_TILE_MAXZOOM}
                    f.write(json.dumps({'type': 'Feature', 'properties': props, 'tippecanoe': tip,
                                        'geometry': json.loads(shapely.to_geojson(g))}, separators=(',', ':')))
                    f.write('\n')
                log(f'tilesin {layer} r{res}: {len(cells)} cells')
    os.replace(os.path.join(out, 'work', 'tiles-cells.geojsonl.tmp'), os.path.join(out, 'work', 'tiles-cells.geojsonl'))


def tool_version(cmd):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        return (r.stdout or r.stderr).strip().splitlines()[0]
    except Exception:
        return None


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def step_manifest(rel, out):
    relman = json.load(open(os.path.join(rel, 'manifest.json')))
    files = []
    for sub in ('tiles',):
        d = os.path.join(out, sub)
        for name in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if name.endswith('.tmp'):
                continue
            p = os.path.join(d, name)
            files.append({'path': f'{sub}/{name}', 'bytes': os.path.getsize(p), 'sha256': sha256(p)})
    layers = {lv: {'minzoom': mz} for lv, mz in LAYERS.items()}
    timings = {}
    tp = os.path.join(out, 'work', 'timings.json')
    if os.path.exists(tp):
        timings = json.load(open(tp))
    man = {
        'release': relman.get('release'),
        'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'layers': layers,
        'cellBands': [{'zoom': [z0, z1], 'res': r} for z0, z1, r in CELL_BANDS],
        'overviewLayers': OVERVIEW_LAYERS,
        'files': files,
        'tools': {k: v for k, v in {
            'tippecanoe': tool_version(['tippecanoe', '--version']),
            'shapely': shapely.__version__, 'geos': shapely.geos_version_string, 'pyarrow': pa.__version__,
        }.items() if v},
        'stepSeconds': timings,
    }
    json.dump(man, open(os.path.join(out, 'stacks.json.tmp'), 'w'), indent=1)
    os.replace(os.path.join(out, 'stacks.json.tmp'), os.path.join(out, 'stacks.json'))
    log(f'manifest: {len(files)} files')


if __name__ == '__main__':
    rel, out, *steps = sys.argv[1:]
    for s in steps:
        {'tilesin': step_tilesin, 'manifest': step_manifest}[s](rel, out)
