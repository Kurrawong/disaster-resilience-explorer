"""Put every file of a release under dist/release/<release>/ and write its
manifest (dec-geom-release-upload). Files are hard links where possible, so a
release costs no extra disk.

Usage: python3 -I scripts/release.py <release> <level>...
Run after scripts/pipeline.sh, scripts/geometry.py and scripts/tiles.sh.
"""
import gzip
import hashlib
import json
import os
import shutil
import sys
from datetime import datetime, timezone

BASE = 'https://example.org/asgs/ed4/'
TYPES = {
    '.pmtiles': 'application/vnd.pmtiles',
    '.parquet': 'application/vnd.apache.parquet',
    '.geojsonl': 'application/geo+json-seq',
    '.nt': 'application/n-triples',
    '.idx': 'text/csv',
    '.json': 'application/json',
    '.gz': 'application/gzip',
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while chunk := f.read(16 * 1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def place(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.exists(dst):
        os.remove(dst)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copyfile(src, dst)


def gzip_to(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    # mtime=0 keeps the archive bytes, and so its hash, the same for the same input.
    with open(src, 'rb') as f, open(dst, 'wb') as raw, \
         gzip.GzipFile(fileobj=raw, mode='wb', compresslevel=6, mtime=0) as out:
        shutil.copyfileobj(f, out, 16 * 1024 * 1024)


def main(release, levels):
    root = f'dist/release/{release}'
    if os.path.exists(root):
        shutil.rmtree(root)
    gzip_to('out/asgs-ed4.nq', f'{root}/asgs-ed4.nq.gz')
    gzip_to('out/asgs-ed4-geometry.nq', f'{root}/asgs-ed4-geometry.nq.gz')
    place('out/geometry/asgs-ed4.pmtiles', f'{root}/asgs-ed4.pmtiles')
    for level in levels:
        for name in (f'{level}.parquet', f'{level}.geojsonl', f'{level}.geojsonl.idx',
                     f'{level}.nt', f'{level}.nt.idx'):
            place(f'out/geometry/{name}', f'{root}/geometry/{name}')
        place(f'out/client/{level}.json', f'{root}/client/{level}.json')
    for name in sorted(os.listdir('reports')):
        place(f'reports/{name}', f'{root}/reports/{name}')

    reports = [json.load(open(f'reports/{n}')) for n in sorted(os.listdir('reports'))]
    run_id = reports[0]['asgs']['runId']
    pm = json.load(open('decisions.json'))
    files = []
    for dirpath, _, names in os.walk(root):
        for name in sorted(names):
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root)
            files.append({'path': rel, 'bytes': os.path.getsize(path), 'sha256': sha256(path),
                          'contentType': TYPES.get(os.path.splitext(name)[1], 'application/octet-stream')})
    files.sort(key=lambda f: f['path'])
    manifest = {
        'release': release,
        'releaseIri': f'{BASE}release/{release}',
        'edition': 'ASGS Edition 4 (July 2026 - June 2031)',
        'created': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'baseIri': BASE,
        'iriTemplate': BASE + '{level}/{code}',
        'crs': 'http://www.opengis.net/def/crs/EPSG/0/7844',
        'levels': levels,
        'featureCounts': json.load(open('out/geometry/counts.json')),
        'tiles': {'path': 'asgs-ed4.pmtiles', 'layers': levels, 'featureKey': 'code',
                  'properties': ['code', 'label']},
        'offsetIndex': {'columns': ['code', 'offset', 'length'],
                        'concatenable': ['geojsonl', 'nt']},
        'graphs': {'data': f'{BASE}graph/data', 'vocab': f'{BASE}graph/vocab',
                   'prov': f'{BASE}graph/prov', 'geometry': f'{BASE}graph/geometry'},
        'prov': {'runId': run_id,
                 'activities': [f"{BASE}run/{run_id}/{r['asgs']['job']}" for r in reports
                                if r['asgs']['job'] != 'prov']},
        'pm': {'project': pm['project'],
               'revisions': [pm['revision'], pm['geometry']['revision']]},
        'sources': json.load(open('data/sources.json'))['files'],
        'files': files,
    }
    with open(f'{root}/manifest.json', 'w') as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)
    total = sum(f['bytes'] for f in files)
    print(f'{root}: {len(files)} files, {total / 1e6:.0f} MB', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
