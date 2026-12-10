// Fail the pipeline when an acceptance condition of wp-asgs-ed4-build-r1 fails.
import { readFileSync } from 'node:fs';

const rows = name => JSON.parse(readFileSync(`out/${name}.json`, 'utf8')).results.bindings;
const source = JSON.parse(readFileSync('out/source-rows.json', 'utf8'));
const CLASS = { aus: 'Australia', ste: 'State', gccsa: 'GreaterCapitalCityStatisticalArea',
  sa4: 'StatisticalArea4', sa3: 'StatisticalArea3', sa2: 'StatisticalArea2', sa1: 'StatisticalArea1' };
const counts = Object.fromEntries(rows('check-counts').map(b =>
  [b.class.value.split('#')[1], Number(b.regions.value)]));
const failures = [];

for (const [level, cls] of Object.entries(CLASS)) {
  if (counts[cls] !== source[level]) failures.push(`${level}: ${counts[cls]} regions, ${source[level]} source rows`);
}
for (const b of rows('check-parents')) failures.push(`${b.region.value}: ${b.problem.value}`);
const prov = rows('check-prov');
const expected = Object.keys(CLASS).length + Number(process.env.GEOMETRY_JOBS ?? 0);
if (prov.length !== expected) failures.push(`${prov.length} ETL activities, expected ${expected}`);
for (const b of prov) if (Number(b.decisions.value) < 1) failures.push(`${b.job.value}: no pm decision`);

if (failures.length) {
  console.error(`checks failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.error('checks passed: counts equal the source, hierarchy sound, provenance complete');
