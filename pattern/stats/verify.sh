#!/usr/bin/env bash
# Checks of release ed4-stats-1 against the "met when" line in decisions.json.
#   verify.sh <work dir> <release dir> <sqlib checkout> <pattern/stats dir>
# Reads the job outputs in <work>/out/rdf and the sources in <work>/data, writes <release>/checks.json
# and <release>/unresolved.csv (observation regions or items that resolve to nothing), and exits 1
# when a check fails.
set -euo pipefail
W=$1 REL=$2
cd "$W"
python3 -I - "$W" "$REL" <<'PY'
import collections, csv, glob, json, re, sys
import duckdb
w, rel = sys.argv[1:]
con = duckdb.connect()
checks = []
def check(name, ok, value):
    checks.append({'check': name, 'ok': bool(ok), 'value': value})
    print(('ok    ' if ok else 'FAIL  ') + name + ': ' + json.dumps(value))

def triples(job, pred=None):
    for line in open(f'{w}/out/rdf/{job}.nt', encoding='utf-8'):
        s, p, rest = line.split(' ', 2)
        if pred is None or p == pred:
            yield s[1:-1], p[1:-1], rest.rsplit(' ', 1)[0]

RDF_TYPE = '<http://www.w3.org/1999/02/22-rdf-syntax-ns#type>'
# 1. Crosswalk: every Ed3 code in each correspondence file is an asgs:Edition3Region, and mapsTo
#    is written exactly where a row has ratio >= 0.5.
ed3 = set()
for level in ('MB', 'SA1', 'SA2', 'SA3', 'SA4', 'GCCSA'):
    f = f'data/CG_{level}_2021_{level}_2026.csv'
    want, half = con.sql(f"""SELECT count(DISTINCT {level}_CODE_2021),
        count(DISTINCT {level}_CODE_2021) FILTER (WHERE CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND {level}_CODE_2026 IS NOT NULL)
        FROM read_csv('{f}', all_varchar = true)""").fetchall()[0]
    regions = {s for s, _, o in triples(f'cg-{level.lower()}', RDF_TYPE) if o == '<https://example.org/asgs/def#Edition3Region>'}
    mapped = {s for s, _, _ in triples(f'cg-{level.lower()}', '<https://example.org/asgs/def#mapsTo>')}
    ed3 |= regions
    check(f'{level}: every Ed3 code is a region', len(regions) == want, {'codes': want, 'regions': len(regions)})
    check(f'{level}: mapsTo where the ratio is 0.5 or more', len(mapped) == half, {'expected': half, 'mapped': len(mapped)})

# Ed3 LGAs are in release ed4-text-1 (job lga-corr); here they are the codes of CG_LGA.
ed3 |= {'https://example.org/asgs/ed3/lga/' + r[0] for r in
        con.sql("SELECT DISTINCT LGA_CODE_2021 FROM read_csv('data/CG_LGA_2021_LGA_2026.csv', all_varchar = true)").fetchall()}

# 2. Statistics: observation counts, regions that resolve, items that exist.
items = set()
for f in glob.glob(f'{w}/out/rdf/class-*.nt'):
    job = f.rsplit('/', 1)[1][:-3]
    items |= {s for s, _, o in triples(job, RDF_TYPE) if o == '<https://example.org/asgs/stat/def#ClassificationItem>'}
items |= {f'https://example.org/asgs/class/seifa/{k}' for k in ('IRSD', 'IRSAD', 'IER', 'IEO')}  # in vocab/stats.ttl
unresolved = []
counts = {}
for f in sorted(glob.glob(f'{w}/out/long/*.parquet')):
    job = f.rsplit('/', 1)[1][:-8]
    rows = con.sql(f"SELECT region, item, count(*) FROM read_parquet('{f}') GROUP BY ALL").fetchall()
    n = sum(r[2] for r in rows)
    counts[job] = n
    bad_r = sorted({r[0] for r in rows if r[0] not in ed3})
    bad_i = sorted({r[1] for r in rows if r[1] is not None and r[1] not in items})
    unresolved += [(job, 'region', x) for x in bad_r] + [(job, 'item', x) for x in bad_i]
    check(f'{job}: every observation region is an Ed3 region', not bad_r, {'observations': n, 'unresolvedRegions': len(bad_r)})
    check(f'{job}: every observation item is a classification item', not bad_i, {'unresolvedItems': len(bad_i)})
check('observations in all', sum(counts.values()) > 0, {'total': sum(counts.values()), **counts})

# MORT: every Table 2 persons row matched a cause group of the LCOD sheet.
con.sql("INSTALL excel; LOAD excel")
t2 = con.sql("""SELECT count(*) FROM (
    SELECT V, Y FROM read_xlsx('data/mort-sa3-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000') WHERE V LIKE 'SA3%' AND Y NOT IN ('All causes', 'Top 20 leading causes', '.')
    UNION ALL
    SELECT V, Y FROM read_xlsx('data/mort-lga-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000') WHERE V LIKE 'LGA%' AND V NOT IN ('LGA99888', 'LGA99999') AND Y NOT IN ('All causes', 'Top 20 leading causes', '.'))""").fetchall()[0][0]
deaths = sum(1 for _ in triples('mort', '<https://example.org/asgs/stat/def#measure>') if _[2] == '<https://example.org/asgs/stat/measure/deaths>')
check('mort: every leading-cause row has a cause item', deaths == t2, {'rows': t2, 'deathsObservations': deaths})

# 3. Classification items: each has a title, and each counted item occurs somewhere.
titled = {s for f in glob.glob(f'{w}/out/rdf/class-*.nt') for s, _, _ in triples(f.rsplit('/', 1)[1][:-3], '<http://purl.org/dc/terms/title>')}
occurs = {s for s, _, _ in triples('occurs')}
counted = {r[0] for r in con.sql(f"SELECT DISTINCT item FROM read_parquet('{w}/out/long/*.parquet') WHERE item IS NOT NULL").fetchall()}
check('every classification item has a title', items - titled <= {i for i in items if '/seifa/' in i}, {'items': len(items)})
check('every counted item occurs in an Ed4 region', counted <= occurs, {'counted': len(counted), 'withOccursIn': len(occurs & counted)})

# 4. QHR: 1,797 places, each linked to a SAL, an LGA or the state.
places = {s for s, _, o in triples('qhr-places', RDF_TYPE) if o.endswith('#QueenslandHeritagePlace>')}
how = collections.Counter(o for _, _, o in triples('qhr-places', '<https://example.org/asgs/places/def#linkedBy>'))
check('1,797 QHR places', len(places) == 1797, len(places))
check('every QHR place is linked', sum(how.values()) == len(places), {k.strip('"'): v for k, v in how.items()})

# 5. SAL and LGA geometry: every SAL or LGA with a Mesh Block polygon has one.
for level in ('SAL', 'LGA'):
    have = {s for s, _, _ in triples(f'{level.lower()}-geometry', '<http://www.opengis.net/ont/geosparql#hasDefaultGeometry>')}
    con.sql("INSTALL spatial; LOAD spatial")
    total, drawable = con.sql(f"""SELECT count(DISTINCT a.{level}_CODE_2026), count(DISTINCT a.{level}_CODE_2026) FILTER (WHERE m.code IS NOT NULL)
        FROM read_xlsx('data/{level}_2026_AUST.xlsx', all_varchar = true) AS a
        LEFT JOIN (SELECT code FROM read_parquet('data/mb.parquet') WHERE geometry IS NOT NULL) AS m ON m.code = a.MB_CODE_2026""").fetchall()[0]
    check(f'{level}: geometry for each with a Mesh Block polygon', len(have) == drawable, {'regions': total, 'withMbPolygons': drawable, 'withGeometry': len(have)})

# 6. Denominators (choice A1 of pattern/stacks/stats-viewer.md): every region with an item of a
#    Census table has that table's total; G01 persons and the Mesh Block counts sum to about the
#    Census count of usual residents (25,422,788; perturbed cells do not add up exactly).
tot = f"read_parquet('{w}/out/long/gcp-totals.parquet')"
# A perturbed total can be 0 while its item cells are not: allowed where the items sum to under 10.
missing = con.sql(f"""WITH m AS (
    SELECT DISTINCT dataset, region FROM read_parquet('{w}/out/long/gcp-*.parquet') WHERE item IS NOT NULL
    EXCEPT SELECT dataset, region FROM {tot} WHERE type IS NOT NULL)
    SELECT count(*), count(*) FILTER (WHERE s >= 10) FROM (
      SELECT m.dataset, m.region, sum(CAST(o.value AS DOUBLE)) AS s FROM m
      JOIN read_parquet('{w}/out/long/gcp-*.parquet') AS o USING (dataset, region) WHERE o.item IS NOT NULL GROUP BY ALL)""").fetchall()[0]
check('every region with a Census item has its table total, or items under 10', missing[1] == 0, {'withoutTotal': missing[0], 'withoutTotalItems10OrMore': missing[1]})
per = dict(con.sql(f"""SELECT split_part(split_part(region, '/ed3/', 2), '/', 1), sum(CAST(value AS DOUBLE))
    FROM {tot} WHERE dataset LIKE '%census2021-persons' GROUP BY 1""").fetchall())
check('G01 persons at SA1, SA2 and LGA each sum to 25.4M within 0.5%', all(abs(per.get(l, 0) - 25422788) < 0.005 * 25422788 for l in ('sa1', 'sa2', 'lga')), {k: int(v) for k, v in per.items()})
mbp, mbn = con.sql(f"""SELECT sum(CAST(value AS DOUBLE)), count(*) FROM read_parquet('{w}/out/long/mb-counts.parquet')
    WHERE measure LIKE '%/persons'""").fetchall()[0]
check('Mesh Block persons sum to 25.4M within 0.5%', abs(mbp - 25422788) < 0.005 * 25422788, {'persons': int(mbp), 'meshBlocksWithPersons': mbn})

# 7. Vocabulary: every measure has a stat:kind, every dataset a stat:level and stat:complete.
STAT = 'https://example.org/asgs/stat/def#'
vt = list(triples('vocab-stats'))
measures = {s for s, _, o in vt if _ == RDF_TYPE[1:-1] and o == f'<{STAT}Measure>'}
datasets = {s for s, _, o in vt if _ == RDF_TYPE[1:-1] and o == '<http://purl.org/linked-data/cube#DataSet>'}
kind = {s for s, p, _ in vt if p == STAT + 'kind'}
level = {s for s, p, _ in vt if p == STAT + 'level'}
complete = {s for s, p, _ in vt if p == STAT + 'complete'}
used_m = {r[0] for r in con.sql(f"SELECT DISTINCT measure FROM read_parquet('{w}/out/long/*.parquet')").fetchall()}
used_d = {r[0] for r in con.sql(f"SELECT DISTINCT dataset FROM read_parquet('{w}/out/long/*.parquet')").fetchall()}
check('every measure has a kind', measures <= kind and used_m <= measures, {'measures': len(measures), 'withKind': len(measures & kind), 'usedNotDeclared': sorted(used_m - measures)})
check('every dataset has a level and complete', datasets <= level & complete and used_d <= datasets, {'datasets': len(datasets), 'usedNotDeclared': sorted(used_d - datasets)})

with open(f'{rel}/unresolved.csv', 'w', newline='') as fh:
    out = csv.writer(fh)
    out.writerow(['job', 'kind', 'iri'])
    out.writerows(unresolved)
json.dump(checks, open(f'{rel}/checks.json', 'w'), indent=1)
sys.exit(0 if all(c['ok'] for c in checks) else 1)
PY
