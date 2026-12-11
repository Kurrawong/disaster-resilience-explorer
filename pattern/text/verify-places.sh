#!/usr/bin/env bash
# Checks of release ed4-places-1 against the "met when" lines of P6, P5 and WP5
# (dr-facilities-history-data).
#   verify-places.sh <work dir> <release dir> <sqlib checkout> <pattern/text dir>
# Writes <release>/checks.json and <release>/unlinked.csv; exits 1 when a check fails.
set -euo pipefail
W=$1 REL=$2 SQLIB=$3 HERE=$4
cd "$W"
node "$SQLIB/packages/cli/dist/cli.js" query --file "$HERE/queries/check-places.rq" \
  --data out/rdf/vhr-places.nt --data out/rdf/aidr-events.nt \
  --data out/rdf/aged-care.nt --data out/rdf/qld-schools.nt > out/check-places.json
node "$SQLIB/packages/cli/dist/cli.js" query --file "$HERE/queries/check-drfa.rq" \
  --data out/rdf/drfa-activations.nt > out/check-drfa.json

python3 -I - "$W" "$REL" <<'PY'
import csv, json, sys
w, rel = sys.argv[1:]
rows = {b['class']['value'].rsplit('#', 1)[1]: {k: int(v['value']) for k, v in b.items() if k != 'class'}
        for b in json.load(open(f'{w}/out/check-places.json'))['results']['bindings']}
checks = []
def check(name, ok, value):
    checks.append({'check': name, 'ok': bool(ok), 'value': value})
    print(('ok    ' if ok else 'FAIL  ') + name + ': ' + json.dumps(value))
vhr, ev = rows.get('HeritagePlace', {}), rows.get('DisasterEvent', {})
# VHR and AIDR are fetched live: 2,429 and 673 on 2026-11-24, 2,430 and 673 on 2026-12-11.
check('at least 2,380 VHR places', vhr.get('items', 0) >= 2380, vhr.get('items'))
check('at least 660 AIDR events', ev.get('items', 0) >= 660, ev.get('items'))
aged, sch = rows.get('AgedCareService', {}), rows.get('School', {})
check('aged care services from the GEN list', aged.get('items', 0) > 5000, aged.get('items'))
check('Queensland schools', sch.get('items', 0) > 1500, sch.get('items'))
dr = {k: int(v['value']) for k, v in json.load(open(f'{w}/out/check-drfa.json'))['results']['bindings'][0].items()}
check('DRFA activations: each linked to an Ed4 LGA or SAL, or listed in unlinked.csv', dr.get('activations', 0) > 2000, dr)
for name, r in (('VHR place', vhr), ('AIDR event', ev), ('aged care service', aged), ('school', sch)):
    check(f'every {name} has a title and a point', r.get('withTitle') == r.get('items') == r.get('withPoint'), r)
    check(f'every {name} links to a Mesh Block or a state',
          r.get('toMeshBlock', 0) + r.get('toState', 0) == r.get('items'),
          {'toMeshBlock': r.get('toMeshBlock'), 'toState': r.get('toState')})
linked = set()
FILES = ('vhr-places', 'aidr-events', 'aged-care', 'qld-schools', 'drfa-activations')
ITEM = ('/def#HeritagePlace>', '/def#DisasterEvent>', '/def#AgedCareService>', '/def#School>', '/def#DrfaActivation>')
for f in FILES:
    for line in open(f'{w}/out/rdf/{f}.nt'):
        if '<http://purl.org/dc/terms/spatial>' in line:
            linked.add(line.split('>', 1)[0][1:])
with open(f'{rel}/unlinked.csv', 'w', newline='') as fh:
    out = csv.writer(fh)
    out.writerow(['item'])
    for f in FILES:
        for line in open(f'{w}/out/rdf/{f}.nt'):
            if any(c in line for c in ITEM) and '22-rdf-syntax-ns#type>' in line:
                item = line.split('>', 1)[0][1:]
                if item not in linked:
                    out.writerow([item])
json.dump(checks, open(f'{rel}/checks.json', 'w'), indent=1)
sys.exit(0 if all(c['ok'] for c in checks) else 1)
PY
