"""Record the source files of the build in <work>/data/sources.json: URL, size, SHA-256 and the
time the file was retrieved (its modification time). enrich.mjs and the PROV graph cite them.
Usage: python3 -I sources.py <workdir> <allocation base url> <geopackage zip url>"""
import datetime
import hashlib
import json
import os
import sys

LEVELS = ['aus', 'ste', 'gccsa', 'sa4', 'sa3', 'sa2', 'sa1', 'mb']


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while chunk := f.read(16 << 20):
            h.update(chunk)
    return h.hexdigest()


def entry(level, path, url):
    real = os.path.realpath(path)
    st = os.stat(real)
    known = previous.get(os.path.basename(path))
    if known and known['bytes'] == st.st_size and known.get('mtime') == int(st.st_mtime):
        return known
    return {'level': level, 'file': os.path.basename(path), 'url': url, 'sha256': sha256(real),
            'bytes': st.st_size, 'mtime': int(st.st_mtime),
            'retrievedAt': datetime.datetime.fromtimestamp(st.st_mtime, datetime.UTC)
            .strftime('%Y-%m-%dT%H:%M:%SZ')}


workdir, alloc, gpkg_url = sys.argv[1:]
os.chdir(workdir)
try:
    previous = {f['file']: f for f in json.load(open('data/sources.json'))['files']}
except FileNotFoundError:
    previous = {}
files = [entry(lv, f'data/{lv.upper()}_2026_AUST.xlsx', f'{alloc}/{lv.upper()}_2026_AUST.xlsx')
         for lv in LEVELS]
files.append(entry('geometry', 'data/boundaries/ASGS_Ed4_2026_Main_Structure_GDA2020.gpkg', gpkg_url))
with open('data/sources.json', 'w') as f:
    json.dump({'edition': 'ASGS Edition 4 (July 2026 - June 2031)', 'files': files}, f, indent=1)
for s in files:
    print(f"{s['file']}: {s['bytes']} bytes, {s['sha256'][:12]}", file=sys.stderr)
