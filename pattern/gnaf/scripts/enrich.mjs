// Add to a sqlib run report what the report does not hold: the source file and its hash, the
// sqlib commit, the agent, the package and the pm decisions the job follows. asgs-rdf
// jobs/prov.* reads these fields; the shape is that of pattern/build/scripts/enrich.mjs.
// From the work directory:
//   node enrich.mjs <report.json> <job> <runId> <source file>
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [reportPath, job, runId, sourcePath] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const pm = JSON.parse(readFileSync(join(here, '../decisions.json'), 'utf8'));
const sources = JSON.parse(readFileSync('data/sources.json', 'utf8'));
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const env = process.env;

const [pkgKey, ...keys] = pm.jobs[job] ?? [];
if (!pkgKey) throw new Error(`no package for job ${job} in decisions.json`);
const plan = pm.packages[pkgKey];
const decisions = keys.map(key => {
  const d = pm.decisions.find(x => x.iri.endsWith(':' + key));
  if (!d) throw new Error(`no decision ${key}`);
  return { iri: d.iri, title: d.title };
});
function sha256File(path) {
  const hash = createHash('sha256');
  const buf = Buffer.alloc(16 * 1024 * 1024);
  const fd = openSync(path, 'r');
  for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n));
  closeSync(fd);
  return hash.digest('hex');
}

// A downloaded source is cited as recorded in data/sources.json and checked by size; a file
// made by an earlier job (out/wiki/articles.parquet) is hashed here and has no URL.
const file = basename(sourcePath);
const known = sources.files.find(s => s.file === file);
if (known && statSync(sourcePath).size !== known.bytes) throw new Error(`${file} changed since download`);
const source = known
  ? { file, url: known.url, sha256: known.sha256, bytes: known.bytes, retrievedAt: known.retrievedAt, blob: known.blob }
  : { file, url: null, sha256: sha256File(sourcePath), bytes: statSync(sourcePath).size, retrievedAt: null, blob: null };
report.asgs = {
  runId, job, source,
  tool: { name: 'sqlib cli', repository: 'https://github.com/recalcitrantsupplant/sqlib',
          commit: env.SQLIB_COMMIT, node: process.version },
  pipeline: { repository: env.PIPELINE_REPO ?? null, commit: env.PIPELINE_COMMIT ?? null },
  agent: env.PIPELINE_AGENT ?? 'claude-code',
  package: plan.package,
  revision: plan.revision,
  decisions,
};
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
