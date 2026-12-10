"""Check a release against the acceptance conditions of
wp-map-geometry-hybrid-r1. Exit 1 when one fails.

  - the feature count per level is the same in the parquet, both offset
    indexes, the PMTiles layer and the geometry graph;
  - every offset index range is one whole record for its code;
  - manifest.json lists every file with its SHA-256.

Usage: python3 -I scripts/check-release.py <release>
"""
import gzip
import hashlib
import json
import os
import struct
import sys

import duckdb


def pmtiles_counts(path):
    with open(path, 'rb') as f:
        header = f.read(127)
        offset, length = struct.unpack('<QQ', header[24:40])
        f.seek(offset)
        raw = f.read(length)
    meta = json.loads(gzip.decompress(raw) if header[97] == 2 else raw)
    return {layer['layer']: layer['count'] for layer in meta['tilestats']['layers']}


def read_index(path):
    with open(path) as f:
        next(f)
        return [(c, int(o), int(n)) for c, o, n in (line.rstrip('\n').split(',') for line in f)]


def main(release):
    root = f'dist/release/{release}'
    manifest = json.load(open(f'{root}/manifest.json'))
    failures = []
    tiles = pmtiles_counts(f'{root}/asgs-ed4.pmtiles')
    db = duckdb.connect()
    for level in manifest['levels']:
        g = f'{root}/geometry/{level}'
        counts = {
            'parquet': db.execute(f"SELECT count(*) FROM read_parquet('{g}.parquet')").fetchone()[0],
            'geojsonl index': len(read_index(f'{g}.geojsonl.idx')),
            'nt index': len(read_index(f'{g}.nt.idx')),
            'pmtiles': tiles.get(level, 0),
        }
        with open(f'{g}.nt', 'rb') as f:
            counts['geometry graph'] = sum(1 for line in f if b'#asWKT> ' in line)
        if len(set(counts.values())) != 1:
            failures.append(f'{level}: counts differ: {counts}')

        with open(f'{g}.geojsonl', 'rb') as f:
            for code, offset, length in read_index(f'{g}.geojsonl.idx'):
                f.seek(offset)
                record = f.read(length)
                if not record.endswith(b'\n') or b'\n' in record[:-1] \
                        or json.loads(record)['properties']['code'] != code:
                    failures.append(f'{level}.geojsonl: range of {code} is not its record')
                    break
        with open(f'{g}.nt', 'rb') as f:
            for code, offset, length in read_index(f'{g}.nt.idx'):
                f.seek(offset)
                lines = f.read(length).splitlines()
                subject = f'<https://example.org/asgs/ed4/{level}/{code}'.encode()
                if len(lines) != 3 or not all(l.startswith(subject) and l.endswith(b' .') for l in lines):
                    failures.append(f'{level}.nt: range of {code} is not its record')
                    break
        print(f'{level}: {counts["parquet"]} features in every part', file=sys.stderr)

    listed = {f['path']: f for f in manifest['files']}
    for dirpath, _, names in os.walk(root):
        for name in names:
            rel = os.path.relpath(os.path.join(dirpath, name), root)
            if rel == 'manifest.json':
                continue
            if rel not in listed:
                failures.append(f'{rel}: not in manifest.json')
                continue
            h = hashlib.sha256()
            with open(os.path.join(dirpath, name), 'rb') as f:
                while chunk := f.read(16 * 1024 * 1024):
                    h.update(chunk)
            if h.hexdigest() != listed[rel]['sha256']:
                failures.append(f'{rel}: SHA-256 differs from manifest.json')

    if failures:
        print('release checks failed:\n  ' + '\n  '.join(failures), file=sys.stderr)
        sys.exit(1)
    print(f'release checks passed: {release}', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1])
