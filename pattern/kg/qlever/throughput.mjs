// Replay the calls of a compare.mjs dump against one store from several clients at once, and
// report the calls answered per second and the latency of each call.
//
//   node throughput.mjs DUMP.json STORE CLIENTS SECONDS      STORE: fuseki or qlever
//
// Each client takes the calls in order from its own starting point and loops until SECONDS pass.
// A QLever call is the sequence of queries that answers it (a page and its count), as in
// compare.mjs. Writes one JSON line: calls, errors, calls per second, and p50/p95/p99 in ms.
// Environment: FUSEKI, QLEVER, KEEPALIVE_FUSEKI, KEEPALIVE_QLEVER as in compare.mjs.
import { readFileSync } from 'node:fs';
import http from 'node:http';

const [dumpFile, store, clients = '4', seconds = '60'] = process.argv.slice(2);
const url = store === 'fuseki' ? (process.env.FUSEKI ?? 'http://127.0.0.1:3331/pattern/sparql') : (process.env.QLEVER ?? 'http://127.0.0.1:7401/');
const keep = (store === 'fuseki' ? process.env.KEEPALIVE_FUSEKI ?? '1' : process.env.KEEPALIVE_QLEVER ?? '0') === '1';
const agent = new http.Agent({ keepAlive: keep, maxSockets: Number(clients) });
const calls = JSON.parse(readFileSync(dumpFile, 'utf8')).map((c) => (store === 'fuseki' ? [c.fuseki] : c.qlever));

function post(query) {
  const graph = /^\s*(PREFIX[^\n]*\n\s*)*CONSTRUCT/i.test(query);
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', agent, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: graph ? 'application/n-triples' : 'application/sparql-results+json' } }, (res) => {
      res.resume();
      res.on('end', () => (res.statusCode === 200 ? resolve() : reject(new Error(String(res.statusCode)))));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(`query=${encodeURIComponent(query)}`);
  });
}

const end = Date.now() + Number(seconds) * 1000;
const ms = [];
let errors = 0;
async function client(k) {
  for (let i = Math.floor((k * calls.length) / Number(clients)); Date.now() < end; i = (i + 1) % calls.length) {
    const t0 = process.hrtime.bigint();
    try {
      for (const q of calls[i]) await post(q);
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    } catch { errors++; }
  }
}
const t0 = Date.now();
await Promise.all(Array.from({ length: Number(clients) }, (_, k) => client(k)));
const secs = (Date.now() - t0) / 1000;
ms.sort((a, b) => a - b);
const q = (p) => Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] ?? NaN);
console.log(JSON.stringify({ store, clients: Number(clients), seconds: secs, calls: ms.length, errors, callsPerSecond: +(ms.length / secs).toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99) }));
