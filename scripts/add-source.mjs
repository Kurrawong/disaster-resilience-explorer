// Record a source file in data/sources.json with its URL, size and SHA-256, so
// enrich-report.mjs can check it and the PROV graph can cite it. A file whose
// entry has the same size is kept as recorded, unless REFRESH=1.
//   node scripts/add-source.mjs <file> <url> <level>
import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

const [path, url, level] = process.argv.slice(2);
const sources = JSON.parse(readFileSync('data/sources.json', 'utf8'));
const file = basename(path);
const bytes = statSync(path).size;
const known = sources.files.find(s => s.file === file);
if (known && known.bytes === bytes && process.env.REFRESH !== '1') process.exit(0);

const hash = createHash('sha256');
const buf = Buffer.alloc(16 * 1024 * 1024);
const fd = openSync(path, 'r');
for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) hash.update(buf.subarray(0, n));
closeSync(fd);

const entry = { level, file, url, sha256: hash.digest('hex'), bytes,
                retrievedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
sources.files = sources.files.filter(s => s.file !== file).concat(entry);
// One entry per line, as the pipeline writes the file.
writeFileSync('data/sources.json', `{"edition":${JSON.stringify(sources.edition)},"files":[\n`
  + sources.files.map(s => JSON.stringify(s)).join('\n,') + '\n]}\n');
