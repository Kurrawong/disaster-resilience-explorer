// Register the study-area queries in sqlib as library `asgs-study`: each queries/*.rq (SELECT) and
// queries/*.ru (UPDATE) as a query whose description is the file's leading comment, and each
// rules/*.srl as a rule set (package dr-srl-priority-clusters). The Area Brief
// fetches the library as a bundle with its updates (GET /libraries/<id>/export-bundle?updates=true)
// and runs it on an Oxigraph store in the page (decision dr-study-graph-in-browser). Idempotent: a
// query gets a new version only when its text changed, and a query whose file is gone is deleted.
//
//   SQLIB_URL=http://127.0.0.1:3035 node pattern/study/bootstrap.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');

export const LIBRARY = 'urn:asgs-pattern:library:study';
export const SLUG = 'asgs-study';
export const queryId = name => `urn:asgs-pattern:study-query:${name}`;

/** A text without its comment lines: the comments go into the sqlib description. */
export const bare = text => text.split('\n').filter(l => !/^\s*#/.test(l)).join('\n').replace(/^\n+/, '');
const comments = text => text.split('\n').filter(l => /^\s*#/.test(l)).map(l => l.replace(/^\s*#\s?/, '')).join(' ').replace(/\s+/g, ' ').trim();

/** Every query file: name, the text stored in sqlib, and the description from its leading # lines. */
export function files() {
  const dir = join(here, 'queries');
  return readdirSync(dir).filter(f => /\.r[qu]$/.test(f)).sort().map(f => {
    const text = readFileSync(join(dir, f), 'utf8');
    const description = text.split('\n').filter(l => l.startsWith('#')).map(l => l.replace(/^#\s?/, '')).join(' ').trim();
    return { name: f.slice(0, -3), text: bare(text), description };
  });
}

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const at = encodeURIComponent;

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const report = { library: 'unchanged', queries: {} };
  const library = {
    name: 'Disaster Resilience Explorer: study areas',
    description: 'Writes and reads of study areas, their workbook steps and results, on a store the caller owns: the Area Brief runs them on Oxigraph in the page.',
  };
  const stored = await call('GET', `/libraries/${at(LIBRARY)}`);
  if (!stored) {
    await call('POST', '/libraries', { id: LIBRARY, ...library });
    report.library = 'created';
  } else if (stored.name !== library.name || stored.description !== library.description) {
    await call('PUT', `/libraries/${at(LIBRARY)}`, library);
    report.library = 'renamed';
  }
  const lib = await call('GET', `/libraries/${at(LIBRARY)}`);
  if (lib.slug !== SLUG) await call('PUT', `/libraries/${at(LIBRARY)}`, { slug: SLUG });
  const all = files();
  for (const { name, text, description } of all) {
    const id = queryId(name);
    let outcome = 'unchanged';
    if (!(await call('GET', `/queries/${at(id)}`))) {
      await call('POST', '/queries', { id, name, description, isPartOf: [LIBRARY] });
      outcome = 'created';
    } else if ((await call('GET', `/queries/${at(id)}`)).description !== description) {
      await call('PUT', `/queries/${at(id)}`, { description });
      outcome = 'described';
    }
    const versions = (await call('GET', `/queries/${at(id)}/versions`)) ?? [];
    if (versions.at(-1)?.queryString !== text) {
      await call('POST', `/queries/${at(id)}/versions`, { queryVersion: { queryString: text, comment: 'pattern/study/bootstrap.mjs' } });
      if (outcome === 'unchanged') outcome = 'versioned';
    }
    report.queries[name] = outcome;
  }
  const names = new Set(all.map(f => f.name));
  const listed = (await call('GET', `/queries/?library=${at(LIBRARY)}&limit=500`)) ?? [];
  for (const q of listed.items ?? listed) {
    if (q.id?.startsWith(queryId('')) && !names.has(q.name)) {
      await call('DELETE', `/queries/${at(q.id)}`);
      report.queries[q.name] = 'deleted';
    }
  }
  // Rule sets: an SRL import makes a new version only when a rule's text changed.
  report.ruleSets = {};
  const rdir = join(here, 'rules');
  for (const f of readdirSync(rdir).filter(f => f.endsWith('.srl')).sort()) {
    // sqlib mints rule set ids, so a rule set is found by its name in the library.
    const name = f.slice(0, -4);
    const file = readFileSync(join(rdir, f), 'utf8');
    const srl = bare(file);
    const description = comments(file);
    const sets = (await call('GET', `/rule-sets?library=${at(LIBRARY)}&limit=500`)) ?? [];
    let id = (sets.items ?? sets).find(r => r.name === name && r.isPartOf?.includes(LIBRARY))?.id;
    let outcome = 'unchanged';
    if (!id) {
      id = (await call('POST', '/rule-sets', { name, description, isPartOf: [LIBRARY] })).id;
      outcome = 'created';
    } else if ((await call('GET', `/rule-sets/${at(id)}`)).description !== description) {
      await call('PUT', `/rule-sets/${at(id)}`, { description });
      outcome = 'described';
    }
    const stored = await call('GET', `/rule-sets/${at(id)}/srl`).catch(() => null);
    if (stored?.srl !== srl) {
      await call('POST', `/rule-sets/${at(id)}/srl`, { srl, comment: 'pattern/study/bootstrap.mjs' });
      if (outcome === 'unchanged') outcome = 'versioned';
    }
    report.ruleSets[name] = outcome;
  }
  console.log(JSON.stringify(report, null, 2));
}
