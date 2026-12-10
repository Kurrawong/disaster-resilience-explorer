// Preload for `sqlib query --endpoint`: Node's fetch sends "User-Agent: node", which
// query.wikidata.org answers with 403. sqlib 0df65f9 has no option for request headers.
// Usage: node --import ./user-agent.mjs cli.js query ... (SQLIB_USER_AGENT overrides the value).
const agent = process.env.SQLIB_USER_AGENT ?? 'asgs-rdf-etl/1 (https://github.com/Kurrawong/disaster-resilience-explorer)';
const base = globalThis.fetch;
globalThis.fetch = (input, init = {}) => {
  const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
  if (!headers.has('user-agent')) headers.set('user-agent', agent);
  return base(input, { ...init, headers });
};
