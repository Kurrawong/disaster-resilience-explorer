// The list of hazard areas the page offers, areas/index.json: every <stem>.geojson in the directory,
// with its name and hazard IRI, in file name order, and damage, the path of its property damage map
// file when damage/<stem>.geojson exists (fire-damage.sh). hazard.sh and fire.sh run it after writing
// an area.
//
//   node areas-index.mjs <areas directory>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
const areas = readdirSync(dir).filter((f) => f.endsWith('.geojson')).sort().map((f) => {
  const p = JSON.parse(readFileSync(join(dir, f), 'utf8')).features[0].properties;
  const stem = f.replace(/\.geojson$/, '');
  const damage = existsSync(join(dir, 'damage', f)) ? { damage: `damage/${f}` } : {};
  return { stem, name: p.name, hazard: p.hazard, ...damage };
});
writeFileSync(join(dir, 'index.json'), JSON.stringify(areas, null, 2) + '\n');
