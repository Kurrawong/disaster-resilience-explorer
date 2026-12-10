"""Record the downloaded sources of the G-NAF build in <work>/data/sources.json: URL, size,
SHA-256, retrieval time (the file's modification time) and the raw blob path.
enrich.mjs and the provenance graph cite them.
Usage: python3 -I sources.py <workdir> <date YYYY-MM-DD> <file>=<source>=<url> ..."""
import datetime
import hashlib
import json
import os
import sys


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while chunk := f.read(16 << 20):
            h.update(chunk)
    return h.hexdigest()


workdir, day, *specs = sys.argv[1:]
os.chdir(workdir)
try:
    previous = {f['file']: f for f in json.load(open('data/sources.json'))['files']}
except FileNotFoundError:
    previous = {}
files = []
for spec in specs:
    name, source, url = spec.split('=', 2)
    real = os.path.realpath(f'data/{name}')
    st = os.stat(real)
    known = previous.get(name)
    if known and known['bytes'] == st.st_size and known.get('mtime') == int(st.st_mtime):
        files.append(known)
        continue
    files.append({'file': name, 'source': source, 'url': url, 'sha256': sha256(real), 'bytes': st.st_size,
                  'mtime': int(st.st_mtime),
                  'retrievedAt': datetime.datetime.fromtimestamp(st.st_mtime, datetime.UTC)
                  .strftime('%Y-%m-%dT%H:%M:%SZ'),
                  'blob': f'raw/{source}/{day}/{name}'})
with open('data/sources.json', 'w') as f:
    json.dump({'files': files}, f, indent=1)
for s in files:
    print(f"{s['file']}: {s['bytes']} bytes, {s['sha256'][:12]}", file=sys.stderr)
