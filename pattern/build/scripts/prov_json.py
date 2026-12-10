"""Group the provenance rows (queries/prov-rows.rq, SPARQL Results JSON) by layer into prov.json,
which the map popup reads from the release. A job's layer is its name without the "geom-" or
"pattern-" prefix.

Usage: python3 -I prov_json.py <rows.json> <prov.json> <release id>
"""
import json
import sys


def main(rows_path, out_path, release):
    rows = json.load(open(rows_path))['results']['bindings']
    layers = {}
    for b in rows:
        job = b['job']['value']
        layer = job.removeprefix('geom-').removeprefix('pattern-')
        layers.setdefault(layer, []).append(
            {'job': job, **{k: b[k]['value'] for k in ('kind', 'key', 'value', 'label') if k in b}})
    out = {'release': release, 'source': 'graph https://example.org/asgs/ed4/graph/prov in asgs-pattern-prov.nq.gz',
           'layers': dict(sorted(layers.items()))}
    with open(out_path, 'w') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    print(f'prov.json: {len(rows)} rows, {len(layers)} layers', file=sys.stderr)


if __name__ == '__main__':
    main(*sys.argv[1:4])
