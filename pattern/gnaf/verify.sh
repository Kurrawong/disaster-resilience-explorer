#!/usr/bin/env bash
# Checks of release ed4-gnaf-1 (package gnaf-build).
#   verify.sh <work dir> <release dir>
# Writes <release>/checks.json and <release>/no-mesh-block.csv; exits 1 when a check fails.
set -euo pipefail
W=$1 REL=$2
cd "$W"
python3 -I - "$W" "$REL" <<'PY'
import gzip, json, sys
import duckdb
w, rel = sys.argv[1:]
c = duckdb.connect()
psv = "read_csv('data/gnaf/*_ADDRESS_DETAIL_psv.psv', delim = '|', header = true, all_varchar = true, quote = '', escape = '')"
g = "read_parquet('out/gnaf.parquet')"
one = lambda q: c.execute(q).fetchone()
checks = []
def check(name, ok, value):
    checks.append({'check': name, 'ok': bool(ok), 'value': value})
    print(('ok    ' if ok else 'FAIL  ') + name + ': ' + json.dumps(value))

src = one(f"SELECT count(*) FROM {psv} WHERE CAST(CONFIDENCE AS INTEGER) > -1")[0]
rows, principals, aliases, fids, fmin, fmax = one(f"""SELECT count(*), count(*) FILTER (WHERE ALIAS_PRINCIPAL = 'P'),
  count(*) FILTER (WHERE ALIAS_PRINCIPAL = 'A'), count(DISTINCT fid), min(fid), max(fid) FROM {g}""")
check('one Core row per address with CONFIDENCE > -1', rows == src, {'source': src, 'rows': rows})
check('fid is 0 to n-1 with no gaps', fids == rows and fmin == 0 and fmax == rows - 1, {'distinct': fids, 'min': fmin, 'max': fmax})
withmb, withfid, withpt = one(f"""SELECT count(MB_2026_CODE) FILTER (WHERE ALIAS_PRINCIPAL = 'P'),
  count(*) FILTER (WHERE ALIAS_PRINCIPAL = 'P' AND MB_2026_CODE IN (SELECT code FROM read_parquet('data/mb-fids.parquet'))),
  count(LATITUDE) FILTER (WHERE ALIAS_PRINCIPAL = 'P') FROM {g}""")
check('at least 99.9% of principals have a 2026 Mesh Block in ed4-pattern-1', withfid >= 0.999 * principals,
      {'principals': principals, 'withMb2026': withmb, 'inPattern': withfid})
check('every principal has a point', withpt == principals, {'withPoint': withpt})
order = one(f"""SELECT count(*) FROM (SELECT g.fid, m.fid AS mbfid, lag(m.fid) OVER (ORDER BY g.fid) AS prev
  FROM {g} g LEFT JOIN read_parquet('data/mb-fids.parquet') m ON m.code = g.MB_2026_CODE) WHERE mbfid < prev""")[0]
check('fids follow Mesh Block fid order', order == 0, {'outOfOrder': order})

nt = lambda f: f'out/rdf/{f}.nt'
types = sum(1 for l in open(nt('gnaf-addresses')) if l.endswith('<https://example.org/asgs/gnaf/def#Address> .\n'))
check('one addr:Address per principal', types == principals, {'addresses': types})
alt = sum(1 for _ in open(nt('gnaf-aliases')))
check('alias labels at most one per alias row', 0 < alt <= aliases, {'altLabels': alt, 'aliasRows': aliases})
counted = sum(int(l.split('"')[1]) for l in open(nt('gnaf-mb-counts')) if '#addressCount>' in l)
inmb = one(f"SELECT count(*) FROM {g} WHERE MB_2026_CODE IS NOT NULL")[0]
check('Mesh Block address counts sum to the rows with a Mesh Block', counted == inmb, {'sum': counted, 'rows': inmb})

c.execute(f"""COPY (SELECT ADDRESS_DETAIL_PID, ADDRESS_LABEL, MB_2026_CODE FROM {g}
  WHERE ALIAS_PRINCIPAL = 'P' AND (MB_2026_CODE IS NULL OR MB_2026_CODE NOT IN (SELECT code FROM read_parquet('data/mb-fids.parquet'))))
  TO '{rel}/no-mesh-block.csv' (HEADER)""")
json.dump(checks, open(f'{rel}/checks.json', 'w'), indent=1)
sys.exit(0 if all(c['ok'] for c in checks) else 1)
PY
