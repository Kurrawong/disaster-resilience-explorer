// Records the benchmark's visitor session: drives the app in headless Chromium through one session
// (two searches, the Canberra 2003 study and its Area Brief, map layers, Explore data) and writes
// every request the app makes to its API, as calls.json, for pool.py.
//
//   APP=http://127.0.0.1:3070/ PLAYWRIGHT=<path to the playwright package> node capture.cjs
//
// The app (just pattern::demo) must run against a KG with the stored queries published.
const { chromium } = require(process.env.PLAYWRIGHT ?? 'playwright');
const APP = process.env.APP ?? 'http://127.0.0.1:3070/';
const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage(); const calls = [];
  p.on('request', r => { const u = r.url(); if (/^http/.test(u) && !/\/assets\/|\.(js|mjs|css|png|svg|woff2?|parquet|pmtiles|geojson|json|nt|html)(\?|$)|\/$/.test(u)) calls.push({ method: r.method(), url: u, body: r.postData() }); });
  await p.goto(APP, { waitUntil: 'networkidle' });
  const e = p.getByText('End tour'); await e.waitFor({ timeout: 8000 }).then(() => e.click(), () => {});
  await p.waitForTimeout(3000);
  const step = async (label, fn) => { try { await fn(); await p.waitForTimeout(4000); console.log('ok', label, calls.length); } catch (x) { console.log('fail', label, String(x).slice(0, 120)); } };
  await step('search belconnen', async () => { await p.locator('input[placeholder^="Find"]').fill('belconnen'); await p.waitForTimeout(2500); await p.keyboard.press('Enter'); });
  await step('search address', async () => { await p.locator('input[placeholder^="Find"]').fill('10 northbourne'); await p.waitForTimeout(2500); await p.keyboard.press('Enter'); });
  await step('canberra study', async () => { await p.locator('#left').getByText(/Canberra bushfires/).first().click(); });
  // The Area Brief runs its steps by itself since 2026-12-12 (no tabs): wait until all are done.
  await step('area brief steps', async () => { await p.locator('#study').getByText(/^\s*(\d+) of \1\s*$/).first().waitFor({ timeout: 240000 }); });
  await step('colour persons', async () => { await p.locator('#left').getByText('Persons', { exact: true }).first().click(); });
  await step('places', async () => { for (const t of ['Aged care services', 'Schools']) await p.locator('#left').getByText(t, { exact: true }).first().click(); });
  await step('explore data', async () => { await p.getByText('Explore data').first().click(); });
  await step('explore search', async () => { const i = p.locator('input[type="search"], input[placeholder*="earch"]').last(); await i.fill('fire'); await p.keyboard.press('Enter'); });
  fs.writeFileSync('calls.json', JSON.stringify(calls, null, 1));
  console.log('calls', calls.length); await b.close();
})();
