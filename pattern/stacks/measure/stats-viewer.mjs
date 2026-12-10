// Browser check of the Area Brief statistics viewer (pattern/stacks/stats-viewer.md): drives the
// page through the statistics views, writes a screenshot of each to measure/stats-viewer/ and the
// timings to measure/stats-viewer.json.
//
//   node measure/stats-viewer.mjs [base URL, default http://127.0.0.1:3071/]
//
// Runs in the Playwright image with --network host (PLAYWRIGHT_FROM names the package directory).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const here = import.meta.dirname ?? dirname(new URL(import.meta.url).pathname);
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_FROM ?? 'playwright');
const BASE = process.argv[2] ?? 'http://127.0.0.1:3071/';
const OUT = join(here, 'stats-viewer');
mkdirSync(OUT, { recursive: true });
const SYDNEY = '151.05,-33.98,151.32,-33.80';

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 920 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
const results = { base: BASE, at: new Date().toISOString(), steps: [] };

const settle = async () => {
  await page.waitForTimeout(150);
  await page.waitForFunction(() => window.__brief?.ready, null, { timeout: 120000 });
  await page.evaluate(() => window.__brief.hitsDone);
  await page.waitForFunction(() => document.querySelector('#busy')?.hidden !== false, null, { timeout: 60000 });
  await page.waitForTimeout(400);
};
const shot = async (name) => page.screenshot({ path: join(OUT, `${name}.png`) });
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  await settle();
  const ms = Date.now() - t0;
  const reads = await page.evaluate(() => window.__brief.stats?.reads.slice(-6) ?? []);
  const calls = await page.evaluate(() => window.__brief.kg.calls.slice(-6).map((c) => ({ tool: c.tool, ms: Math.round(c.ms), bytes: c.bytes })));
  results.steps.push({ name, ms, reads: reads.map((r) => ({ ...r, ms: Math.round(r.ms) })), calls });
  await shot(name);
  console.log(`${name}: ${ms} ms`);
}

// 1. Page load at a Sydney view, SA1 boundaries.
const t0 = Date.now();
await page.goto(`${BASE}?engine=maplibre&source=sop&at=${SYDNEY}&level=sa1`, { waitUntil: 'load' });
await settle();
results.load = { ms: Date.now() - t0, paint: await page.evaluate(() => window.__brief.last.paint) };
console.log(`load: ${results.load.ms} ms, paint ${Math.round(results.load.paint?.ms ?? 0)} ms`);
await shot('01-load');

// 2. Statistics group: open the occupation dataset; counts are SA1s in view.
await step('02-facet-occupation', async () => {
  await page.locator('button.dsrow', { hasText: 'occupation' }).first().click();
  await page.waitForFunction(() => [...document.querySelectorAll('.srow .n')].some((n) => /SA1s/.test(n.textContent)), null, { timeout: 60000 });
});
results.facetRows = await page.evaluate(() => [...document.querySelectorAll('.srow')].map((b) => b.textContent.trim()));

// 3. Managers on the map, share.
await step('03-managers-share', async () => {
  await page.locator('.srow', { hasText: 'Managers' }).first().click();
  await page.waitForSelector('#legend.stat svg.histo', { timeout: 60000 });
});
results.legend = await page.innerText('#legend');

for (const [i, mode] of [['04', 'density'], ['05', 'dots'], ['06', 'lq']]) {
  await step(`${i}-managers-${mode}`, async () => {
    await page.click(`#statbar button[data-a="stat-mode"][data-v="${mode}"]`);
  });
}

// 7. Back to share, drag a range on the histogram.
await page.click('#statbar button[data-a="stat-mode"][data-v="share"]');
await settle();
await step('07-range', async () => {
  const b = await page.locator('#legend svg.histo').boundingBox();
  await page.mouse.move(b.x + b.width * 0.6, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.95, b.y + 20, { steps: 5 });
  await page.mouse.up();
});

// 8. A region from the top list: the region panel's Statistics section.
await page.click('#statbar .chip button');
await settle();
await step('08-region-profile', async () => {
  await page.locator('#legend .tb button').first().click();
  await page.waitForSelector('#detail .pblock', { timeout: 60000 });
});
results.profile = (await page.innerText('#detail')).slice(0, 1200);

// 9. Sort the profile by vs Australia.
await step('09-profile-vs-australia', async () => {
  await page.click('#detail button[data-a="stat-sort"][data-v="lq"]');
});

// 10. Smoothing at SA1.
await page.click('#detail button.x');
await settle();
await step('10-smooth', async () => {
  await page.check('#statbar input[data-a="stat-smooth"]');
});
await page.uncheck('#statbar input[data-a="stat-smooth"]');
await settle();

// 11. The same map from the item-values query.
await step('11-source-kg', async () => {
  await page.selectOption('#s-statsrc', 'kg');
});
await page.selectOption('#s-statsrc', 'parquet');
await settle();

// 12. SA2 level.
await step('12-level-sa2', async () => {
  await page.click('#statbar button[data-a="stat-level"][data-v="sa2"]');
});

// 13. Text search: Statistics rows for a language.
await page.click('#statbar button[data-a="stat-off"]');
await settle();
await step('13-search-punjabi', async () => {
  await page.fill('#q', 'punjabi');
  await page.waitForFunction(() => [...document.querySelectorAll('.srow')].some((b) => /Punjabi/i.test(b.textContent)), null, { timeout: 60000 });
});
await step('14-punjabi-lq', async () => {
  await page.locator('.srow', { hasText: 'Punjabi' }).first().click();
  await page.waitForSelector('#legend.stat svg.histo', { timeout: 60000 });
  await page.click('#statbar button[data-a="stat-mode"][data-v="lq"]');
});

// 15. A council as a name result.
await page.click('#statbar button[data-a="stat-off"]');
await settle();
await step('15-council', async () => {
  await page.click('button[data-a="scope"][data-v="all"]');
  await page.fill('#q', 'ballarat');
  await page.waitForSelector('.rows button[data-named^="lga:"]', { timeout: 60000 });
  await page.locator('.rows button[data-named^="lga:"]').first().click();
  await page.waitForFunction(() => /Mesh Blocks/.test(document.querySelector('#detail')?.textContent ?? ''), null, { timeout: 60000 });
});
results.names = await page.evaluate(() => [...document.querySelectorAll('.left .frow')].slice(0, 12).map((r) => r.textContent.trim()));

results.errors = errors;
writeFileSync(join(here, 'stats-viewer.json'), JSON.stringify(results, null, 1) + '\n');
console.log('errors', JSON.stringify(errors.slice(0, 12)));
await browser.close();
