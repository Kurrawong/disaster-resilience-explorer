// Advanced search: a tree of conditions on index fields. A group joins what it holds with AND or
// OR, and groups nest. The side facets cover the common fields (OR within a field, AND across);
// this is for nesting and for the fields the side does not show. The tree becomes one CQL2-JSON
// filter per index: region conditions go to the features tools, text conditions to the documents
// tools, and a group keeps only the conditions of the index it is built for.

const F = "urn:jena:lucene:field#";

export type Op = "=" | "!=" | ">" | ">=" | "<" | "<=";
export interface Cond { field: string; op: Op; value: string }
export interface Group { join: "and" | "or"; items: Node[] }
export type Node = Cond | Group;
export type Advanced = Group;

const isGroup = (n: Node): n is Group => "items" in n;

interface FieldDef {
  k: string;
  label: string;
  index: "features" | "documents";
  kind: "enum" | "number" | "text";
  ops: Op[];
  values?: [string, string][];
}

export const STATES: [string, string][] = [
  ["1", "New South Wales"], ["2", "Victoria"], ["3", "Queensland"], ["4", "South Australia"],
  ["5", "Western Australia"], ["6", "Tasmania"], ["7", "Northern Territory"], ["8", "Australian Capital Territory"], ["9", "Other Territories"],
];
export const stateIri = (code: string) => `https://example.org/asgs/ed4/ste/${code}`;

export const FIELDS: FieldDef[] = [
  { k: "area", label: "Area, km²", index: "features", kind: "number", ops: [">", ">=", "<", "<="] },
  { k: "code", label: "Code", index: "features", kind: "text", ops: ["=", "!="] },
  { k: "layer", label: "Region level", index: "features", kind: "enum", ops: ["=", "!="],
    values: [["ste", "State"], ["gccsa", "Capital city area"], ["sa4", "SA4"], ["sa3", "SA3"], ["sa2", "SA2"], ["sa1", "SA1"], ["sal", "Suburb"], ["lga", "Council"]] },
  { k: "changeLabel", label: "Change since Ed3", index: "features", kind: "enum", ops: ["=", "!="],
    values: [["No change", "No change"], ["New", "New"], ["Code change", "Code change"], ["Name change", "Name change"]] },
  { k: "ancSte", label: "Region state", index: "features", kind: "enum", ops: ["=", "!="], values: STATES.map(([c, n]) => [stateIri(c), n]) },
  { k: "docChars", label: "Article length", index: "documents", kind: "number", ops: [">", ">=", "<", "<="] },
  { k: "docType", label: "Text type", index: "documents", kind: "enum", ops: ["=", "!="],
    values: [["https://example.org/asgs/text/def#WikipediaArticle", "Wikipedia article"],
      ["https://example.org/asgs/places/def#HeritagePlace", "Heritage place"],
      ["https://example.org/asgs/places/def#DisasterEvent", "Disaster event"]] },
  { k: "docSte", label: "Text state", index: "documents", kind: "enum", ops: ["=", "!="], values: STATES.map(([c, n]) => [stateIri(c), n]) },
];
export const FIELD = Object.fromEntries(FIELDS.map((f) => [f.k, f]));
const OP_LABEL: Record<Op, string> = { "=": "is", "!=": "is not", ">": ">", ">=": "≥", "<": "<", "<=": "≤" };

export function newCond(field = "area"): Cond {
  const f = FIELD[field];
  return { field, op: f.ops[0], value: f.values?.[0]?.[0] ?? "" };
}
export const newAdvanced = (): Advanced => ({ join: "and", items: [newCond()] });

function condCql(c: Cond): object | null {
  const f = FIELD[c.field];
  if (!f || c.value.trim() === "") return null;
  const prop = { property: F + f.k };
  if (f.kind === "number") {
    const n = Number(c.value);
    return Number.isFinite(n) ? { op: c.op, args: [prop, n] } : null;
  }
  const eq = { op: "=", args: [prop, c.value.trim()] };
  return c.op === "!=" ? { op: "not", args: [eq] } : eq;
}

function nodeCql(n: Node, index: FieldDef["index"]): object | null {
  if (!isGroup(n)) return FIELD[n.field]?.index === index ? condCql(n) : null;
  const parts = n.items.map((x) => nodeCql(x, index)).filter((x): x is object => !!x);
  return parts.length === 0 ? null : parts.length === 1 ? parts[0] : { op: n.join, args: parts };
}

/** CQL2-JSON for the conditions on one index, or "" when there are none. */
export function cqlFor(adv: Advanced | null, index: FieldDef["index"]): string {
  const c = adv ? nodeCql(adv, index) : null;
  return c ? JSON.stringify(c) : "";
}

/** The one region level the tree pins down (a top-level AND condition "Region level is"), for the map to draw. */
export function pinnedLayer(adv: Advanced | null): string | null {
  if (!adv) return null;
  const top = adv.join === "and" || adv.items.length === 1 ? adv.items.filter((x): x is Cond => !isGroup(x)) : [];
  const eq = top.filter((r) => r.field === "layer" && r.op === "=");
  return eq.length === 1 ? eq[0].value : null;
}

function valid(n: unknown, depth = 0): n is Node {
  if (!n || typeof n !== "object" || depth > 4) return false;
  const o = n as Record<string, unknown>;
  if (Array.isArray(o.items)) return (o.join === "and" || o.join === "or") && o.items.every((x) => valid(x, depth + 1));
  return typeof o.field === "string" && !!FIELD[o.field] && typeof o.value === "string";
}

export function parseAdvanced(s: string | null): Advanced | null {
  if (!s) return null;
  try {
    const a = JSON.parse(s) as unknown;
    if (valid(a) && isGroup(a)) return a;
  } catch {}
  return null;
}

/** The node at a path such as "0.2" (indexes into nested items); "" is the root. */
export function at(adv: Advanced, path: string): Node {
  return path === "" ? adv : path.split(".").reduce<Node>((n, i) => (n as Group).items[Number(i)], adv);
}
export function parentOf(adv: Advanced, path: string): [Group, number] {
  const parts = path.split(".");
  const i = Number(parts.pop());
  return [at(adv, parts.join(".")) as Group, i];
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const opt = (v: string, l: string, on: boolean) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(l)}</option>`;

function condHtml(c: Cond, path: string): string {
  const f = FIELD[c.field];
  const fields = (["features", "documents"] as const).map((index) =>
    `<optgroup label="${index === "features" ? "Regions" : "Text"}">${FIELDS.filter((x) => x.index === index).map((x) => opt(x.k, x.label, x.k === c.field)).join("")}</optgroup>`).join("");
  const val = f.kind === "enum"
    ? `<select data-adv="value" data-p="${path}" aria-label="Value">${f.values!.map(([v, l]) => opt(v, l, v === c.value)).join("")}</select>`
    : `<input data-adv="value" data-p="${path}" aria-label="Value" value="${esc(c.value)}" ${f.kind === "number" ? 'type="number" step="any"' : 'type="text"'}>`;
  return `<div class="cond"><select data-adv="field" data-p="${path}" aria-label="Field">${fields}</select><select data-adv="op" data-p="${path}" aria-label="Operator">${f.ops.map((o) => opt(o, OP_LABEL[o], o === c.op)).join("")}</select>${val}<button class="x" data-a="adv-del" data-p="${path}" aria-label="Remove" title="Remove">×</button></div>`;
}

function groupHtml(g: Group, path: string, depth: number): string {
  const kids = g.items.map((n, i) => {
    const p = path === "" ? String(i) : `${path}.${i}`;
    return `<div class="node">${isGroup(n) ? groupHtml(n, p, depth + 1) : condHtml(n, p)}</div>`;
  }).join("");
  const join = g.items.length > 1 ? `<button class="join" data-a="adv-join" data-p="${path}" title="Switch between AND and OR">${g.join.toUpperCase()}</button>` : "";
  const del = depth ? `<button class="x" data-a="adv-del" data-p="${path}" aria-label="Remove group" title="Remove group">×</button>` : "";
  // The join label sits beside the conditions only, centred on the bracket; the add buttons follow below.
  return `<div class="grp ${g.join} d${depth % 3}${g.items.length > 1 ? " many" : ""}"><div class="kids">${join}${kids}</div><div class="gacts"><button class="btn sub" data-a="adv-add" data-p="${path}">Condition</button>${depth < 3 ? `<button class="btn sub" data-a="adv-group" data-p="${path}">Group</button>` : ""}${del}</div></div>`;
}

export function renderAdvanced(adv: Advanced): string {
  const r = cqlFor(adv, "features"), d = cqlFor(adv, "documents");
  return `<div class="adv"><div class="ahead"><b>Advanced search</b><button class="x" data-a="adv-cancel" aria-label="Close" title="Close">×</button></div>
    <div class="abody">${groupHtml(adv, "", 0)}
    <details class="prov"><summary>CQL2-JSON</summary>${r ? `<div class="crumbs">Regions</div><pre>${esc(r)}</pre>` : ""}${d ? `<div class="crumbs">Text</div><pre>${esc(d)}</pre>` : ""}</details></div>
    <div class="afoot"><button class="btn" data-a="adv-clear">Clear</button><span class="spacer"></span><button class="btn" data-a="adv-cancel">Cancel</button><button class="btn primary" data-a="adv-search">Search</button></div></div>`;
}
