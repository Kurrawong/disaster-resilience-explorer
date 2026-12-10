// Register asgs-rdf in sqlib (dec-viewer-via-sqlib-http): the Fuseki backend,
// one library, the viewer's queries from queries/*.rq and wrybill's named
// queries, each as a query with a version. Running it again only adds a
// version where a query's text changed. The catalogue is held in memory
// (compose.yaml), so after a restart this rebuilds it.
//
//   SQLIB_URL=http://127.0.0.1:3025 WRYBILL=../../wrybill node bootstrap-sqlib.mjs
//
// `node bootstrap-sqlib.mjs --bundle dist/bootstrap-sqlib.mjs` writes a copy of
// this script with every query text inside it, which needs only Node 18 or later
// and no checkout: the VM runs that copy after each sqlib start.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const here = import.meta.dirname ?? dirname(new URL(import.meta.url).pathname);
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3025').replace(/\/$/, '');
const wrybill = resolve(here, process.env.WRYBILL ?? '../../wrybill');
/** The query texts, filled in by --bundle; null reads them from the checkout. */
const BUNDLED = {
  "asgs-ancestors": "# The regions that contain one region, outermost first. Parameter: ?region.\n# geo:sfWithin is matched as a variable predicate and the rest of the way up is\n# skos:broader, because Fuseki's GeoSPARQL support rewrites a constant\n# geo:sfWithin into a spatial test (dec-sfwithin-not-in-paths).\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?ancestor ?label ?class (COUNT(DISTINCT ?up) AS ?depth) WHERE {\n  VALUES ?region { UNDEF }\n  ?region ?within ?parent . FILTER (?within = geo:sfWithin)\n  ?parent skos:broader* ?ancestor .\n  ?ancestor rdfs:label ?label ; a ?class .\n  FILTER (STRSTARTS(STR(?class), STR(asgs:)))\n  ?ancestor skos:broader* ?up .\n} GROUP BY ?ancestor ?label ?class ORDER BY ?depth\n",
  "asgs-child-count": "# How many regions are directly within one region. Parameter: ?region.\n# geo:sfWithin as a variable predicate: see asgs-ancestors.rq.\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT (COUNT(?child) AS ?children) WHERE {\n  VALUES ?region { UNDEF }\n  ?child ?within ?region . FILTER (?within = geo:sfWithin)\n}\n",
  "asgs-children": "# The regions directly within one region. Parameters: ?region; LIMIT 0001, OFFSET 0002.\n# geo:sfWithin as a variable predicate: see asgs-ancestors.rq.\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?child ?label ?code ?class WHERE {\n  VALUES ?region { UNDEF }\n  ?child ?within ?region . FILTER (?within = geo:sfWithin)\n  ?child rdfs:label ?label ; dcterms:identifier ?code ; a ?class .\n  FILTER (STRSTARTS(STR(?class), STR(asgs:)))\n} ORDER BY ?code LIMIT 0001 OFFSET 0002\n",
  "asgs-level-counts": "# Regions per level.\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX prov: <http://www.w3.org/ns/prov#>\nPREFIX text: <http://jena.apache.org/text#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?class (COUNT(?region) AS ?regions) WHERE {\n  ?region a geo:Feature, ?class .\n  FILTER (STRSTARTS(STR(?class), STR(asgs:)))\n} GROUP BY ?class ORDER BY ?regions\n",
  "asgs-provenance": "# The ETL run that made one level, its source and output, and the pm decisions\n# behind it. Parameter: ?job, the level key such as \"sa2\".\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX prov: <http://www.w3.org/ns/prov#>\nPREFIX text: <http://jena.apache.org/text#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?activity ?label ?started ?rows ?source ?sourceUrl ?sourceSha ?output ?outputSha ?tool ?decision ?decisionLabel WHERE {\n  VALUES ?job { UNDEF }\n  GRAPH <https://example.org/asgs/ed4/graph/prov> {\n    ?activity asgs:job ?job ; rdfs:label ?label ; prov:startedAtTime ?started ; asgs:rows ?rows ;\n      prov:used ?source ; prov:generated ?output .\n    ?source asgs:sha256 ?sourceSha ; prov:atLocation ?sourceUrl .\n    ?output asgs:sha256 ?outputSha .\n    OPTIONAL { ?activity prov:wasAssociatedWith ?tool FILTER (CONTAINS(STR(?tool), \"github.com\")) }\n    OPTIONAL { ?activity prov:wasInfluencedBy ?decision . ?decision rdfs:label ?decisionLabel }\n  }\n}\n",
  "asgs-region": "# Every triple about one region, with the graph it is in. Parameter: ?region.\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX prov: <http://www.w3.org/ns/prov#>\nPREFIX text: <http://jena.apache.org/text#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?p ?o ?g WHERE {\n  VALUES ?region { UNDEF }\n  GRAPH ?g { ?region ?p ?o }\n} ORDER BY ?p ?o\n",
  "asgs-search": "# Regions whose name or code matches a Lucene query, best first.\n# Parameters: ?q, a Lucene query string such as \"perth*\"; LIMIT 0001.\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX geo: <http://www.opengis.net/ont/geosparql#>\nPREFIX prov: <http://www.w3.org/ns/prov#>\nPREFIX text: <http://jena.apache.org/text#>\nPREFIX asgs: <https://example.org/asgs/def#>\nSELECT ?region ?label ?code ?class ?score WHERE {\n  VALUES ?q { UNDEF }\n  (?region ?score) text:query ?q .\n  ?region rdfs:label ?label ; dcterms:identifier ?code ; a ?class .\n  FILTER (STRSTARTS(STR(?class), STR(asgs:)))\n} ORDER BY DESC(?score) LIMIT 0001\n",
  "wrybill-schemes": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT ?scheme ?label ?concepts WHERE {\n  {\n    SELECT ?scheme (COUNT(DISTINCT ?c) AS ?concepts) WHERE {\n      ?scheme a skos:ConceptScheme .\n      OPTIONAL { ?c skos:inScheme ?scheme }\n    } GROUP BY ?scheme\n  }\n  OPTIONAL { ?scheme skos:prefLabel|dcterms:title|rdfs:label|schema:name ?label }\n}",
  "wrybill-scheme": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nCONSTRUCT { ?scheme ?p ?o } WHERE {\n  VALUES ?scheme { UNDEF }\n  ?scheme ?p ?o .\n}",
  "wrybill-scheme-concepts": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nCONSTRUCT { ?c ?p ?o } WHERE {\n  {\n    SELECT DISTINCT ?c WHERE {\n      VALUES ?scheme { UNDEF }\n      {\n        ?c skos:inScheme|skos:topConceptOf ?scheme\n      } UNION {\n        ?scheme skos:hasTopConcept ?c\n      } UNION {\n        ?scheme skos:hasTopConcept|^skos:topConceptOf ?top .\n        ?c (skos:broader|^skos:narrower)+ ?top .\n      }\n    } ORDER BY ?c LIMIT 0001 OFFSET 0002\n  }\n  ?c ?p ?o .\n}",
  "wrybill-profile": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT ?p (COUNT(DISTINCT ?c) AS ?concepts) (COUNT(*) AS ?values) (GROUP_CONCAT(DISTINCT ?kind; separator=\" \") AS ?kinds) WHERE {\n  {\n    SELECT DISTINCT ?c WHERE {\n      VALUES ?scheme { UNDEF }\n      {\n        ?c skos:inScheme|skos:topConceptOf ?scheme\n      } UNION {\n        ?scheme skos:hasTopConcept ?c\n      } UNION {\n        ?scheme skos:hasTopConcept|^skos:topConceptOf ?top .\n        ?c (skos:broader|^skos:narrower)+ ?top .\n      }\n    } ORDER BY ?c LIMIT 0001\n  }\n  ?c ?p ?o .\n  BIND(IF(isIRI(?o), \"IRI\", IF(isBlank(?o), \"blank\", IF(LANG(?o) != \"\", CONCAT(\"@\", LANG(?o)), STR(DATATYPE(?o))))) AS ?kind)\n} GROUP BY ?p",
  "wrybill-sample-size": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT (COUNT(?c) AS ?n) WHERE {\n  {\n    SELECT DISTINCT ?c WHERE {\n      VALUES ?scheme { UNDEF }\n      {\n        ?c skos:inScheme|skos:topConceptOf ?scheme\n      } UNION {\n        ?scheme skos:hasTopConcept ?c\n      } UNION {\n        ?scheme skos:hasTopConcept|^skos:topConceptOf ?top .\n        ?c (skos:broader|^skos:narrower)+ ?top .\n      }\n    } ORDER BY ?c LIMIT 0001\n  }\n}",
  "wrybill-search": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT ?c ?rank ?matched ?label ?scheme WHERE {\n  {\n    SELECT ?c (MIN(?r) AS ?rank) (MIN(?sl) AS ?sort) (SAMPLE(?m) AS ?matched) WHERE {\n      VALUES ?q { UNDEF }\n      VALUES ?in { UNDEF }\n      ?c a skos:Concept ; ?p ?m .\n      VALUES ?p { skos:prefLabel skos:altLabel skos:notation rdfs:label }\n      FILTER(isLiteral(?m) && CONTAINS(LCASE(STR(?m)), LCASE(STR(?q))))\n      FILTER(!BOUND(?in) || EXISTS { ?c skos:inScheme ?in })\n      OPTIONAL { ?c skos:prefLabel ?pl }\n      BIND(LCASE(STR(COALESCE(?pl, ?m))) AS ?sl)\n      BIND((IF(LCASE(STR(?m)) = LCASE(STR(?q)), 0, IF(STRSTARTS(LCASE(STR(?m)), LCASE(STR(?q))), 2, 4))) + IF(?p = skos:prefLabel, 0, 1) AS ?r)\n    } GROUP BY ?c ORDER BY ?rank ?sort ?c LIMIT 0001 OFFSET 0002\n  }\n  OPTIONAL { ?c skos:prefLabel ?label }\n  OPTIONAL { ?c skos:inScheme ?scheme }\n}",
  "wrybill-search-count": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT (COUNT(DISTINCT ?c) AS ?n) WHERE {\n  VALUES ?q { UNDEF }\n  VALUES ?in { UNDEF }\n  ?c a skos:Concept ; ?p ?m .\n  VALUES ?p { skos:prefLabel skos:altLabel skos:notation rdfs:label }\n  FILTER(isLiteral(?m) && CONTAINS(LCASE(STR(?m)), LCASE(STR(?q))))\n  FILTER(!BOUND(?in) || EXISTS { ?c skos:inScheme ?in })\n}",
  "wrybill-search-schemes": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT ?scheme (COUNT(DISTINCT ?c) AS ?n) WHERE {\n  VALUES ?q { UNDEF }\n  ?c a skos:Concept ; ?p ?m ; skos:inScheme ?scheme .\n  VALUES ?p { skos:prefLabel skos:altLabel skos:notation rdfs:label }\n  FILTER(isLiteral(?m) && CONTAINS(LCASE(STR(?m)), LCASE(STR(?q))))\n} GROUP BY ?scheme",
  "wrybill-describe": "DESCRIBE ?resource WHERE {\n  VALUES ?resource { UNDEF }\n}",
  "wrybill-referrers": "SELECT DISTINCT ?s ?p WHERE {\n  VALUES ?resource { UNDEF }\n  ?s ?p ?resource .\n  FILTER(isIRI(?s))\n} LIMIT 0001",
  "wrybill-labels": "PREFIX skos: <http://www.w3.org/2004/02/skos/core#>\nPREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\nPREFIX dcterms: <http://purl.org/dc/terms/>\nPREFIX schema: <https://schema.org/>\n\nSELECT ?p ?label WHERE {\n  VALUES ?resource { UNDEF }\n  VALUES ?p { skos:prefLabel rdfs:label dcterms:title schema:name skos:definition }\n  ?resource ?p ?label .\n  FILTER(isLiteral(?label))\n}"
};
const FUSEKI = process.env.FUSEKI_QUERY_URL ?? 'http://fuseki:3030/asgs/sparql';

export const LIBRARY = 'urn:asgs-rdf:library:viewer';
export const BACKEND = 'urn:asgs-rdf:backend:fuseki';
export const queryId = name => `urn:asgs-rdf:query:${name}`;

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const at = id => encodeURIComponent(id);

async function ensure(path, body) {
  if (await call('GET', `${path}/${at(body.id)}`)) return 'unchanged';
  await call('POST', path, body);
  return 'created';
}

async function texts() {
  if (BUNDLED) return new Map(Object.entries(BUNDLED));
  const map = new Map();
  for (const f of readdirSync(join(here, 'queries')).filter(f => f.endsWith('.rq')).sort()) {
    map.set(f.slice(0, -3), readFileSync(join(here, 'queries', f), 'utf8'));
  }
  const { QUERIES } = await import(join(wrybill, 'packages/core/src/sparql/queries.ts'));
  for (const [name, text] of Object.entries(QUERIES)) map.set(name, text);
  return map;
}

const bundleAt = process.argv.indexOf('--bundle');
if (bundleAt > 0) {
  const out = resolve(process.argv[bundleAt + 1]);
  const own = readFileSync(new URL(import.meta.url), 'utf8');
  const all = Object.fromEntries(await texts());
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, own.replace('const BUNDLED = null;', () => `const BUNDLED = ${JSON.stringify(all, null, 2)};`));
  console.log(`${out}: ${Object.keys(all).length} queries`);
  process.exit(0);
}

const report = {};
report.backend = await ensure('/backends', {
  id: BACKEND, name: 'ASGS Edition 4 (Fuseki with Lucene)', backendType: 'http',
  endpoint: FUSEKI, queryMethod: 'post',
  description: 'Jena Fuseki holding the asgs-rdf data, vocabulary and provenance graphs, with a Lucene index of region labels and codes.',
});
report.library = await ensure('/libraries', {
  id: LIBRARY, name: 'asgs-rdf viewer',
  description: 'The queries the asgs-rdf viewer runs, and the wrybill queries that draw the AUS to SA2 hierarchy.',
  defaultBackend: BACKEND, allowedBackends: [BACKEND],
});

// The viewer's queries, then wrybill's under their own names.
report.queries = {};
for (const [name, text] of await texts()) {
  const id = queryId(name);
  let outcome = await ensure('/queries', { id, name, isPartOf: [LIBRARY], defaultBackend: BACKEND });
  const versions = (await call('GET', `/queries/${at(id)}/versions`)) ?? [];
  const current = versions.at(-1);
  if (!current || current.queryString !== text) {
    await call('POST', `/queries/${at(id)}/versions`, { queryVersion: { queryString: text, comment: 'bootstrap-sqlib.mjs' } });
    if (outcome === 'unchanged') outcome = 'versioned';
  }
  report.queries[name] = outcome;
}
console.log(JSON.stringify(report, null, 2));
