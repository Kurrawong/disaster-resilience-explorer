// Wait up to 2 min for the published search tool to answer 200 (sqlib publishes tools when it
// starts). Run on the services' network: node docker/wait-tools.mjs [base URL, default http://front]
const u = `${process.argv[2] || "http://front"}/tools/asgs-pattern/features-query?limit=1&f=json`;
for (let i = 0; i < 60; i++) {
  if ((await fetch(u).then((r) => r.status, () => 0)) === 200) process.exit(0);
  await new Promise((r) => setTimeout(r, 2000));
}
console.error(`no answer from ${u}`);
process.exit(1);
