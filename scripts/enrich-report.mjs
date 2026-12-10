// Add to a sqlib run report what the report does not hold: the source file and
// its hash, the sqlib commit, the agent and the pm decisions the job follows
// (dec-prov-from-run-reports). Usage:
//   node scripts/enrich-report.mjs <report.json> <job> <runId> [source file]
// A geometry job (geom-<level>) follows the geometry package and its decisions.
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, writeFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const [reportPath, job, runId, sourcePath] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const pm = JSON.parse(readFileSync('decisions.json', 'utf8'));
const sources = JSON.parse(readFileSync('data/sources.json', 'utf8'));
const env = process.env;

const geometry = job.startsWith('geom-');
const decisionKeys = job === 'prov' ? pm.jobs.prov : geometry ? pm.jobs.geometry : pm.jobs.level;
const plan = geometry ? pm.geometry : pm;

// Hash in pieces: the GeoPackage is about 900 MB.
function sha256File(path) {
  const hash = createHash('sha256');
  const buf = Buffer.alloc(16 * 1024 * 1024);
  const fd = openSync(path, 'r');
  for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n));
  closeSync(fd);
  return hash.digest('hex');
}
const decisions = decisionKeys.map(key => pm.decisions.find(d => d.iri.endsWith(':' + key)));

let source = null;
if (sourcePath) {
  const file = basename(sourcePath);
  const sha256 = sha256File(sourcePath);
  const known = sources.files.find(s => s.file === file);
  if (known && known.sha256 !== sha256) throw new Error(`${file} changed since download`);
  source = { file, url: known?.url ?? null, sha256, bytes: statSync(sourcePath).size,
             retrievedAt: known?.retrievedAt ?? null };
}

report.asgs = {
  runId,
  job,
  source,
  tool: { name: 'sqlib cli', repository: 'https://github.com/recalcitrantsupplant/sqlib',
          commit: env.SQLIB_COMMIT, node: process.version },
  pipeline: { repository: env.PIPELINE_REPO ?? null, commit: env.PIPELINE_COMMIT ?? null },
  agent: env.PIPELINE_AGENT ?? 'claude-code',
  package: plan.package,
  revision: plan.revision,
  decisions,
};
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
