// Send the calls of a compare.mjs dump (DRY=1, from pool.py's sessions) to one store.
//
//   node drive.mjs measure DUMP.json STORE OUT.json   each call once, from one client
//   node drive.mjs stream DUMP.json STORE CLIENTS SECONDS
//
// STORE is fuseki or qlever. A QLever call is the sequence of queries that answers it (a page and
// its count), timed as one, as in compare.mjs.
//
// measure runs the calls in a random order (SHUFFLE, the seed, default 1) and writes each call's
// name, session, repeat mark and time. It leaves out a call its session already asked for
// (repeat "within"), which would be a repeat of a measured call. REPS (1) times each call that many
// times, after WARMUP_RUNS (0) unmeasured runs, for the hot load; LIMIT keeps the first LIMIT calls.
//
// stream plays whole sessions, from the first session numbered START (default 0) or more, each
// client taking the next session not yet started and sending its calls in order, until SECONDS
// pass (0: no limit) or no session is left. It prints one JSON line: calls per second (the calls that
// finished inside the SECONDS window, divided by SECONDS, or by the time taken if the sessions ran out first), latency over all calls and over the calls no
// other session asks for (a failed call counts at TIMEOUT_MS), the sessions started, `next` (the first session not started, for the
// next stream's START) and `exhausted` when the sessions ran out first. bench.sh uses it for the
// warm-up (set A) and for throughput (set C).
//
// Environment: FUSEKI, QLEVER, KEEPALIVE_FUSEKI (1), KEEPALIVE_QLEVER (0) as in compare.mjs.
// TIMEOUT_MS (60000) is both stores' query timeout (config.ttl's arq:queryTimeout, serve.sh -s); the
// client gives up 10 s after it.
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';

const [mode, dumpFile, store, ...rest] = process.argv.slice(2);
const url = store === 'fuseki' ? (process.env.FUSEKI ?? 'http://127.0.0.1:3331/pattern/sparql') : (process.env.QLEVER ?? 'http://127.0.0.1:7401/');
const keep = (store === 'fuseki' ? process.env.KEEPALIVE_FUSEKI ?? '1' : process.env.KEEPALIVE_QLEVER ?? '0') === '1';
const agent = new http.Agent({ keepAlive: keep, maxSockets: 64 });
const TIMEOUT = Number(process.env.TIMEOUT_MS ?? 60000);
const calls = JSON.parse(readFileSync(dumpFile, 'utf8')).map((c) => ({ ...c, queries: store === 'fuseki' ? [c.fuseki] : c.qlever }));

function post(query) {
  const graph = /^\s*(PREFIX[^\n]*\n\s*)*CONSTRUCT/i.test(query);
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', agent, timeout: TIMEOUT + 10000, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: graph ? 'application/n-triples' : 'application/sparql-results+json' } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => (res.statusCode === 200 ? resolve() : reject(new Error(`${res.statusCode} ${Buffer.concat(chunks).toString().slice(0, 200)}`))));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('client timeout')));
    req.on('error', reject);
    req.end(`query=${encodeURIComponent(query)}`);
  });
}

async function time(call) {
  const t0 = process.hrtime.bigint();
  for (const q of call.queries) await post(q);
  return Number(process.hrtime.bigint() - t0) / 1e6;
}

function shuffle(xs, seed) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
}

const pct = (ms, p) => { const s = [...ms].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : null; };

async function measure(out) {
  const reps = Number(process.env.REPS ?? 1), warmups = Number(process.env.WARMUP_RUNS ?? 0);
  const todo = shuffle(calls.filter((c) => c.repeat !== 'within'), Number(process.env.SHUFFLE ?? 1)).slice(0, Number(process.env.LIMIT ?? Infinity));
  const results = [];
  for (const c of todo) {
    const r = { name: c.name, session: c.session, repeat: c.repeat ?? null, ms: [] };
    try {
      for (let i = 0; i < warmups + reps; i++) { const ms = await time(c); if (i >= warmups) r.ms.push(Math.round(ms * 10) / 10); }
    } catch (e) { r.error = String(e.message ?? e).slice(0, 200); }
    results.push(r);
  }
  writeFileSync(out, JSON.stringify(results));
  // A failed call counts at the timeout.
  const all = results.flatMap((r) => (r.error ? [TIMEOUT] : r.ms));
  console.log(JSON.stringify({ store, calls: results.length, errors: results.filter((r) => r.error).length, p50: pct(all, 0.5), p95: pct(all, 0.95) }));
}

async function stream(clients, seconds) {
  const sessions = [...new Set(calls.map((c) => c.session))].sort((a, b) => a - b);
  let next = sessions.findIndex((x) => x >= Number(process.env.START ?? 0));
  if (next < 0) next = sessions.length;
  const first = next;
  const end = seconds > 0 ? Date.now() + seconds * 1000 : Infinity;
  const all = [], fresh = [];
  let errors = 0, done = 0, inWindow = 0;
  async function client() {
    while (Date.now() < end && next < sessions.length) {
      const s = sessions[next++];
      for (const c of calls.filter((x) => x.session === s)) {
        if (Date.now() >= end) return;
        let ms;
        try { ms = await time(c); } catch { errors++; ms = TIMEOUT; }
        all.push(ms); if (!c.repeat) fresh.push(ms);
        if (Date.now() <= end) inWindow++;
      }
      done++;
    }
  }
  const t0 = Date.now();
  await Promise.all(Array.from({ length: clients }, client));
  const secs = (Date.now() - t0) / 1000;
  console.log(JSON.stringify({
    store, clients, window: seconds, seconds: secs, calls: all.length, callsInWindow: inWindow, errors,
    // Over the window, or over the time taken when the sessions ran out before it ended.
    callsPerSecond: +(inWindow / (seconds > 0 ? Math.min(seconds, secs) : secs)).toFixed(2),
    p50: pct(all, 0.5), p95: pct(all, 0.95), p99: pct(all, 0.99), freshP50: pct(fresh, 0.5), freshP95: pct(fresh, 0.95),
    sessionsStarted: next - first, sessionsFinished: done, next: sessions[next] ?? sessions[sessions.length - 1] + 1, exhausted: next >= sessions.length && Date.now() < end,
  }));
}

if (mode === 'measure') await measure(rest[0]);
else if (mode === 'stream') await stream(Number(rest[0] ?? 1), Number(rest[1] ?? 60));
else { console.error('mode: measure or stream'); process.exit(2); }
