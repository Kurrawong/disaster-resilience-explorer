// Add to a sqlib run report what the report does not hold: the source file and its hash,
// the sqlib commit, the agent, the package and the pm decisions the job follows. The prov
// job (asgs-rdf jobs/prov.*) reads these fields. Same shape as asgs-rdf
// scripts/enrich-report.mjs, with the pattern package for the new jobs. Usage, from the
// work directory:
//   node enrich.mjs <report.json> <job> <runId> <kind> [source file]
// kind: level (asgs-rdf r1 jobs), geometry (asgs-rdf geometry jobs), pattern (mb, pattern-*).
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [reportPath, job, runId, kind, sourcePath] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url));
const asgs = JSON.parse(readFileSync(join(here, '../../../decisions.json'), 'utf8'));
const pattern = JSON.parse(readFileSync(join(here, '../decisions.json'), 'utf8'));
const sources = JSON.parse(readFileSync('data/sources.json', 'utf8'));
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const env = process.env;

const pick = (pm, keys) => keys.map(key => {
  const d = pm.decisions.find(x => x.iri.endsWith(':' + key));
  if (!d) throw new Error(`no decision ${key}`);
  return d;
});
let plan, decisions;
if (kind === 'level') { plan = asgs; decisions = pick(asgs, asgs.jobs.level); }
else if (kind === 'geometry') { plan = asgs.geometry; decisions = pick(asgs, asgs.jobs.geometry); }
else if (kind === 'pattern') {
  plan = pattern;
  decisions = pick(pattern, pattern.jobs[job === 'mb' ? 'mb' : 'pattern']);
} else throw new Error(`unknown kind ${kind}`);

function sha256File(path) {
  const hash = createHash('sha256');
  const buf = Buffer.alloc(16 * 1024 * 1024);
  const fd = openSync(path, 'r');
  for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n));
  closeSync(fd);
  return hash.digest('hex');
}

let source = null;
if (sourcePath) {
  const file = basename(sourcePath);
  const known = sources.files.find(s => s.file === file);
  // The recorded hash of a source file is checked; a derived file (out/pattern/*.parquet) is hashed here.
  const sha256 = known?.sha256 ?? sha256File(sourcePath);
  if (known && statSync(sourcePath).size !== known.bytes) throw new Error(`${file} changed since download`);
  source = { file, url: known?.url ?? null, sha256, bytes: statSync(sourcePath).size,
             retrievedAt: known?.retrievedAt ?? null };
}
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
