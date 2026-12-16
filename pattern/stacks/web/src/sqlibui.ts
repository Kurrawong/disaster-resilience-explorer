// Links into the sqlib UI: a stored query or rule set opened there, with the arguments a call used,
// as a share link (/queries/<id>?version=<n>&backend=<id>#share=v1.<deflated JSON>).
const params = new URLSearchParams(location.search);
/** The sqlib UI: ?sqlibUi=<url>; on a local host, the one beside the demo on monstera; else the
 *  web app the Pages build puts at <site>/sqlib/. */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const SQLIB_UI = (params.get("sqlibUi") ?? (LOCAL ? "http://127.0.0.1:3036" : new URL("sqlib", new URL(".", location.href)).href)).replace(/\/$/, "");

export type Term = { type: "uri" | "literal"; value: string; datatype?: string; "xml:lang"?: string };
export type Arg = { head: { vars: string[] }; results: { bindings: Record<string, Term>[] } };

async function share(payload: { arguments?: Arg[] }): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = "";
  for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
  return `v1.${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** A stored query in the sqlib UI, at a version, on a backend, with these arguments filled in. */
export async function queryLink(id: string, o: { version?: number | null; backend?: string; arguments?: Arg[] } = {}): Promise<string> {
  const q = new URLSearchParams();
  if (o.version) q.set("version", String(o.version));
  if (o.backend) q.set("backend", o.backend);
  const args = (o.arguments ?? []).filter((a) => a.head.vars.length);
  const hash = args.length ? `#share=${await share({ arguments: args })}` : "";
  return `${SQLIB_UI}/queries/${encodeURIComponent(id)}${q.size ? `?${q}` : ""}${hash}`;
}

/** A rule set in the sqlib UI. */
export const ruleSetLink = (id: string) => `${SQLIB_UI}/rules/${encodeURIComponent(id)}`;

const XSD = "http://www.w3.org/2001/XMLSchema#";
/** A tool parameter's value as a term: an IRI when it looks like one, a typed number, else a string. */
function term(v: string): Term {
  if (/^(https?|urn):[^\s<>"{}|^`\\]+$/.test(v)) return { type: "uri", value: v };
  if (/^-?\d+$/.test(v)) return { type: "literal", value: v, datatype: XSD + "integer" };
  if (/^-?\d+\.\d+$/.test(v)) return { type: "literal", value: v, datatype: XSD + "decimal" };
  return { type: "literal", value: v };
}

/** A published tool's call as execute arguments: one row per VALUES parameter of the query text. */
export function toolArguments(text: string, values: Record<string, string>): Arg[] {
  const out: Arg[] = [];
  for (const m of text.matchAll(/VALUES\s*(\?\w+|\((?:\s*\?\w+)+\s*\))\s*\{\s*\(?(?:\s*UNDEF)+\s*\)?\s*\}/g)) {
    const vars = m[1].replace(/[()]/g, " ").trim().split(/\s+/).map((v) => v.slice(1));
    const row = Object.fromEntries(vars.filter((v) => v in values).map((v) => [v, term(values[v])]));
    if (Object.keys(row).length) out.push({ head: { vars }, results: { bindings: [row] } });
  }
  return out;
}
