#!/usr/bin/env bash
# Checks of release ed4-text-1 against the "met when" lines of P1 and P2.
#   verify.sh <work dir> <release dir> <sqlib checkout> <pattern/text dir>
# Writes <release>/checks.json and <release>/wiki-unlinked.csv; exits 1 when a check fails.
set -euo pipefail
W=$1 REL=$2 SQLIB=$3 HERE=$4
cd "$W"
q() { local file=$1; shift; local args=(); for d in "$@"; do args+=(--data "out/rdf/$d.nt"); done
      node "$SQLIB/packages/cli/dist/cli.js" query --file "$HERE/queries/$file.rq" "${args[@]}"; }

q check-regions sal lga > out/check-regions.json
q check-sal-10001 sal-overlap > out/check-sal-10001.json
q check-no-sa2 sal lga sal-overlap lga-overlap > out/check-no-sa2.json
q check-articles wiki-articles > out/check-articles.json
q check-links wiki-articles wiki-regions sal lga > out/check-links.json
q check-dangling wiki-regions sal lga > out/check-dangling.json
q unlinked-articles wiki-articles wiki-regions > out/unlinked.json

python3 -I - "$W" "$REL" <<'EOF'
import csv, json, sys
w, rel = sys.argv[1:]
def rows(name):
    return [{k: v['value'] for k, v in b.items()} for b in json.load(open(f'{w}/out/{name}.json'))['results']['bindings']]
checks = []
def check(name, ok, value):
    checks.append({'check': name, 'ok': bool(ok), 'value': value})
    print(('ok    ' if ok else 'FAIL  ') + name + ': ' + json.dumps(value))

reg = {r['class'].rsplit('#', 1)[1]: r for r in rows('check-regions')}
sal, lga = reg['SuburbAndLocality'], reg['LocalGovernmentArea']
check('15,377 SALs', int(sal['regions']) == 15377, sal['regions'])
check('567 LGAs', int(lga['regions']) == 567, lga['regions'])
check('SAL Mesh Blocks sum to 374,917', int(sal['meshBlocks']) == 374917, sal['meshBlocks'])
check('LGA Mesh Blocks sum to 374,917', int(lga['meshBlocks']) == 374917, lga['meshBlocks'])
s = rows('check-sal-10001')
check('SAL 10001 returns its SA2', len(s) >= 1, s)
n = int(rows('check-no-sa2')[0]['withoutSa2'])
check('every SAL and LGA overlaps an SA2', n == 0, n)
a = rows('check-articles')[0]
sel = {}
for b in json.load(open(f'{w}/data/wikidata-asgs-articles.srj'))['results']['bindings']:
    q = b['item']['value'].rsplit('/', 1)[1]
    sel.setdefault(q, {'title': b['title']['value'], 'url': b['article']['value'], 'codes': set()})['codes'].add(b['code']['value'])
found = set()
for line in open(f'{w}/out/rdf/wiki-articles.nt'):
    if '<https://example.org/asgs/text/def#WikipediaArticle>' in line:
        found.add(line.split('>', 1)[0].rsplit('/', 1)[1])
missing = sorted(set(sel) - found)
with open(f'{rel}/wiki-missing.csv', 'w', newline='') as f:
    out = csv.writer(f)
    out.writerow(['qid', 'title', 'url', 'codes2021'])
    for q in missing:
        out.writerow([q, sel[q]['title'], sel[q]['url'], ' '.join(sorted(sel[q]['codes']))])
# Wikidata is queried live: 12,459 on 2026-11-24, 12,465 on 2026-12-11. A drop of more than 2 % fails.
check('at least 12,200 articles selected', len(sel) >= 12200, len(sel))
check('selected articles found in the dataset (at least 99%), the rest in wiki-missing.csv',
      len(found & set(sel)) >= 0.99 * len(sel) and len(found - set(sel)) == 0,
      {'found': len(found & set(sel)), 'missing': len(missing), 'loaded': int(a['articles'])})
check('every article has its revision URL', a['withRevision'] == a['articles'], a['withRevision'])
check('every article has a body', a['withBody'] == a['articles'], {'withBody': a['withBody'], 'bodyChars': a.get('bodyChars')})
links = {r['kind']: int(r['articles']) for r in rows('check-links')}
total = sum(links.values())
share = links.get('linked', 0) / total if total else 0
check('at least 95% of articles link to an Ed4 SAL or LGA', share >= 0.95, {**links, 'share': round(share, 4)})
d = int(rows('check-dangling')[0]['dangling'])
check('every region link names an Ed4 region', d == 0, d)
unlinked = rows('unlinked')
with open(f'{rel}/wiki-unlinked.csv', 'w', newline='') as f:
    out = csv.writer(f)
    out.writerow(['article', 'title', 'code2021', 'not_in_correspondence'])
    for r in unlinked:
        out.writerow([r['article'], r['title'], r['code2021'], r.get('notInCorrespondence', '')])
check('unlinked articles listed with their codes', len({r['article'] for r in unlinked}) == links.get('unlinked', 0),
      {'articles': len({r['article'] for r in unlinked}), 'rows': len(unlinked)})
json.dump(checks, open(f'{rel}/checks.json', 'w'), indent=1)
sys.exit(0 if all(c['ok'] for c in checks) else 1)
EOF
