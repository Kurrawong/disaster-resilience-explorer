// Register the pattern queries in sqlib: the Fuseki backend, the library
// `asgs-pattern` (slug of the published tools), and each queries/*.rq as a
// query with a version that carries its `tool` object. Idempotent: running it
// again adds a version only where a query's text or tool changed. Published
// tools take effect at sqlib's next start, so restart sqlib after a change:
//
//   SQLIB_URL=http://127.0.0.1:3035 node bootstrap.mjs && docker compose restart sqlib
// A query of the library whose file is gone is deleted. The query texts build no CQL or Lucene
// syntax: callers send the filter (CQL2-JSON) and the query string as values.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const here = import.meta.dirname ?? dirname(new URL(import.meta.url).pathname);
const api = (process.env.SQLIB_URL ?? 'http://127.0.0.1:3035').replace(/\/$/, '');
const FUSEKI = process.env.FUSEKI_QUERY_URL ?? 'http://fuseki:3030/pattern/sparql';

export const LIBRARY = 'urn:asgs-pattern:library:kg';
export const SLUG = 'asgs-pattern';
export const BACKEND = 'urn:asgs-pattern:backend:fuseki';
export const queryId = name => `urn:asgs-pattern:query:${name}`;

const s = (description, extra = {}) => ({ kind: 'string', description, ...extra });
const int = description => ({ kind: 'integer', description });
const F = 'urn:jena:lucene:field#';
const QUERY = s('Lucene query string over the fields (analysed text, phrases in double quotes, field:term). Default "*".');
const FIELDS = idx => s(`The fields the query searches: a JSON list of field IRIs, or "default". The page uses ${idx}.`);
const CQL = idx => s(`CQL2-JSON filter over the ${idx} index fields (field IRIs ${F}<name>), built by the caller: and, or, not, =, in, <, <=, >, >=, s_intersects with a bbox. Default none.`);
const FEATURE_FIELDS = `["${F}label","${F}labelPrefix","${F}codePrefix"] (name, name prefixes, code prefixes)`;
const DOC_FIELDS = `["${F}docTitle","${F}docAbstract","${F}docBody"]`;

/** The tool object of each query: name = file name, its own parameters. */
export const TOOLS = {
  'features-query': {
    description: 'Features by a Lucene query, every luc:query argument as one VALUES row: fields, query, filter, sort, limit, offset, after. Returns the total and one page of (iri, layer, fid, code); fid is empty for suburbs and councils (layers sal and lga), which have none. Names come from the label cache, or the labels query. Page by cursor: after "*" for the first page, then the last row\'s cursor. Defaults: fields "default", query "*", no filter, no sort, limit 50, offset 0.',
    params: { fields: FIELDS(FEATURE_FIELDS), query: QUERY, filter: CQL('reference'),
      sort: s('Sort spec, as luc:query takes it. Default by score.'), limit: int('Rows, default 50.'),
      offset: int('Rows to skip, default 0.'), after: s('Cursor from the last row of the previous page, or "*".') },
  },
  'features-facet': {
    description: 'Facet counts over the reference index, every luc:facet argument as one VALUES row: fields, query, facets, filter, maxValues. Sideways: a field the filter selects on is counted without its own selection, as a filter panel wants; features-facet-drilldown counts under the whole filter. Defaults: facets the layer field, maxValues 0 (all).',
    params: { fields: FIELDS(FEATURE_FIELDS), query: QUERY,
      facets: s(`JSON list of the fields to count, or range objects, such as ["${F}layer",{"field":"${F}area","ranges":[null,1,10,null]}].`),
      filter: CQL('reference'), maxValues: int('Most values per facet, default 0 (all).') },
  },
  'features-facet-drilldown': {
    description: 'Facet counts over the reference index under the whole filter (drill-down), every luc:facet argument as one VALUES row: fields, query, facets, filter, maxValues. Counts per area (an ancestor field such as ancSa3) or per cell (cell5 to cell8) for the map. luc:facet takes the count mode only as a constant, hence its own query.',
    params: { fields: FIELDS(FEATURE_FIELDS), query: QUERY, facets: s(`JSON list of the fields to count, such as ["${F}ancSa3"] or ["${F}cell6"].`),
      filter: CQL('reference'), maxValues: int('Most values per facet, default 0 (all).') },
  },
  'features-fids': {
    description: 'Every fid that matches a Lucene query and filter, ascending, up to a limit, read from the fidKey doc value with luc:fields and no join to the KG: the bulk id path for the map. Use f=tsv: a header line ?fid, then one integer per line. Default limit 200,000.',
    params: { fields: FIELDS(FEATURE_FIELDS), query: QUERY, filter: CQL('reference'), limit: int('Most fids, default 200000.') },
  },
  'pattern-feature': {
    description: 'One feature, chosen by a CQL2-JSON filter (layer and fid), as rows of (f, p, value, layer): its code, label, layer, fid, area, change label and types by predicate; its bbox as pat:minLon, pat:minLat, pat:maxLon and pat:maxLat (the build\'s stored bbox, else the WKT envelope); the areas it lies in by geo:sfWithin and skos:broaderTransitive, with each area\'s layer. Names of those areas come from the label cache. No geometry, and no provenance: the map reads that from prov.json in the release.',
    params: { filter: { ...CQL('reference'), required: true } },
  },
  'documents-query': {
    description: 'Text items (articles, heritage places, disaster events) in the instance index by a Lucene query, every luc:query argument as one VALUES row: fields, query, filter, sort, limit, offset. The instance index also holds G-NAF addresses, so a caller that wants text items only filters docType to the text types. Returns the total and one page of (iri, url, score, chars), ranked by BM25. Titles come from the label cache, or the labels query. Defaults: fields "default" (title, abstract and body), query "*", no filter, limit 50, offset 0.',
    params: { fields: FIELDS(DOC_FIELDS), query: QUERY, filter: CQL('instance'),
      sort: s('Sort spec, as luc:query takes it. Default by score.'), limit: int('Rows, default 50.'), offset: int('Rows to skip, default 0.') },
  },
  'reference-documents-query': {
    description: 'Classification items (stat:ClassificationItem, the items of the statistics datasets) in the reference index by a Lucene query over their text fields, every luc:query argument as one VALUES row: fields, query, filter, sort, limit, offset. The same query as documents-query, on the index that also holds the regions, so filter docType = https://example.org/asgs/stat/def#ClassificationItem. Returns the total and one page of (iri, url, score, chars), ranked by BM25. Titles come from the label cache, or the labels query. Defaults: fields "default", query "*", no filter, limit 50, offset 0.',
    params: { fields: FIELDS(DOC_FIELDS), query: QUERY, filter: CQL('reference'),
      sort: s('Sort spec, as luc:query takes it. Default by score.'), limit: int('Rows, default 50.'), offset: int('Rows to skip, default 0.') },
  },
  'documents-facet': {
    description: 'Facet counts over the instance index, every luc:facet argument as one VALUES row: fields, query, facets, filter, maxValues. An item counts once in each area its region touches. The index also holds G-NAF addresses (docType https://example.org/asgs/gnaf/def#Address): filter docType to the text types to count text items only. Sideways. Defaults: facets the docType field, maxValues 0 (all).',
    params: { fields: FIELDS(DOC_FIELDS), query: QUERY,
      facets: s(`JSON list of the fields to count, such as ["${F}docType","${F}docSte"].`),
      filter: CQL('instance'), maxValues: int('Most values per facet, default 0 (all).') },
  },
  'documents-item': {
    description: 'One text item by IRI (article, heritage place or disaster event), as rows of (p, value, class, fid, measure): its type, title, url, revision, license, modified, abstract, chars, source and matchedBy by predicate; notes, vhrNumber, address, status, registeredOn, theme, category, architect and municipality for places; eventType, startDate, endDate and linkedBy for events; the suburb, council, Mesh Block or state it links to (dcterms:spatial, with class); the SA2s it touches (p empty, value the SA2, fid its fid); impacts (plc:impact, measure and amount). Names of linked regions come from the label cache. No body text.',
    params: { item: { kind: 'iri', description: 'The item IRI.', required: true } },
  },
  'documents-text': {
    description: 'The full text of one item, for the item panel: an article body, a heritage place\'s historical notes or an event description. One item per call; lists of hits carry no text.',
    params: { item: { kind: 'iri', description: 'The item IRI.', required: true } },
  },
  'documents-item-fids': {
    description: 'The Mesh Block fids of the region a text item links to, ascending, for the map to draw as one hit set: every Mesh Block of a SAL or LGA, or the one Mesh Block of a place or event; a state link gives none. Use f=tsv.',
    params: { item: { kind: 'iri', description: 'The item IRI.', required: true } },
  },
  'region-statistics': {
    description: 'Statistics for one Ed4 region (SA2, SA3, LGA and others), from release ed4-stats-1: every observation reported for that region, and every observation reported for an Ed3 region that corresponds to it, as rows of (dataset, item, measure, period, value, source, ratio). source is the region the publisher reported; ratio is the ABS RATIO_FROM_TO from source to this region (1 for a direct observation). An estimate for this region is the sum of value times ratio, which holds for counts (persons, businesses, deaths, dwellings) and not for rates, deciles or index scores. item is empty for a dataset with no classification (population). IRIs only: names of datasets, items and measures come from the label cache.',
    params: { region: { kind: 'iri', description: 'The Ed4 region IRI, such as https://example.org/asgs/ed4/sa2/101021007.', required: true } },
  },
  'item-values': {
    description: 'One statistic over many Ed4 regions, for the map (pattern/stacks/stats-viewer.md, choice C1). The regions are the reference index hits of fields, query and filter (a layer and a bbox, or a fid list), up to limit. Per region: fid, region, estimate, denominator, rows, quality. estimate is the sum of value times asgs:ratioFromTo over the Ed3 rows into the region for a measure of stat:kind count (0 where no row has an observation), else the value of the Ed3 region whose asgs:mapsTo names it (empty where none). denominator is the sum of the stat:TableTotal of the dataset times the ratio (empty when the dataset has none). rows is the number of Ed3 rows, quality the worst individualQuality of them (Good, Acceptable, Poor). Defaults: fields "default", query "*", limit 20000.',
    params: { dataset: { kind: 'iri', description: 'The qb:DataSet, such as https://example.org/asgs/stat/dataset/census2021-occupation.', required: true },
      item: { kind: 'iri', description: 'The classification item, such as https://example.org/asgs/class/anzsco/1.', required: true },
      measure: { kind: 'iri', description: 'The measure, such as https://example.org/asgs/stat/measure/persons.', required: true },
      fields: FIELDS(FEATURE_FIELDS), query: QUERY, filter: CQL('reference'), limit: int('Most regions, default 20000.') },
  },
  'stats-catalogue': {
    description: 'The statistics vocabulary of release ed4-stats-1 for a viewer: each qb:DataSet (kind "dataset") with its source, stat:complete and one row per stat:level; each stat:Measure (kind "measure") with stat:kind (count, rate, score, decile, rank) as measureKind, and unit. Titles come from the label cache. No parameters.',
    params: {},
  },
  'region-fids': {
    description: 'The Mesh Block fids within a region that has no fid of its own (a suburb or council, layer sal or lga), ascending, for the map to draw as one hit set. A constant geo:sfWithin is the GeoSPARQL property function here. Use f=tsv.',
    params: { region: { kind: 'iri', description: 'The region IRI, such as https://example.org/asgs/ed4/sal/20001.', required: true } },
  },
  'addresses-query': {
    description: 'G-NAF principal addresses by a Lucene query over the instance index (label and alias labels), which also holds text items, so filter docType = https://example.org/asgs/gnaf/def#Address; every luc:query argument as one VALUES row: fields, query, filter, sort, limit, offset, after. Returns the total and one page of (iri, fid, label, mb), the page read from the KG by IRI. The filter can use addrMb, addrSa1 to addrSte, addrSal, addrLga and s_intersects on addrLocation with a bbox. Defaults: fields "default", query "*", no filter, limit 20.',
    params: { fields: FIELDS(`["${F}addrLabel"]`), query: QUERY, filter: CQL('instance'),
      sort: s('Sort spec, as luc:query takes it. Default by score.'), limit: int('Rows, default 20.'),
      offset: int('Rows to skip, default 0.'), after: s('Cursor from the last row of the previous page, or "*".') },
  },
  'addresses-fids': {
    description: 'Every address fid (row of gnaf.parquet) that matches a Lucene query and filter over the instance index (filter docType = https://example.org/asgs/gnaf/def#Address), ascending, from the addrFidKey doc value with no join to the KG. Use f=tsv. Default limit 200,000.',
    params: { fields: FIELDS(`["${F}addrLabel"]`), query: QUERY, filter: CQL('instance'), limit: int('Most fids, default 200000.') },
  },
  'address': {
    description: 'One G-NAF address: its label, fid (row of gnaf.parquet, which holds the full record), point WKT, Edition 4 Mesh Block, and the areas that hold the Mesh Block (SA1 to state by skos:broaderTransitive; suburb and council by geo:sfWithin). Names of the areas come from the label cache.',
    params: { address: { kind: 'iri', description: 'The address IRI, such as https://example.org/asgs/gnaf/address/GANSW704129809.', required: true } },
  },
  'area-counts': {
    description: 'Count statistics summed over a study area, from release ed4-stats-1. The area is a list of Ed3 SA1s, each with the share of its persons inside the area (share, from the Mesh Block weights) and optional low and high shares. Per dataset, item and measure of stat:kind count: estimate = sum(value × share), low and high the same sum with the low and high shares (the share where they are left out), regions the number of SA1s with a value. total is true for the dataset\'s stat:TableTotal row, the denominator of item shares. Census tables only: other datasets are not published at SA1. IRIs only: names come from the label cache.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs, such as https://example.org/asgs/ed3/sa1/10102100701.' },
      share: { kind: 'decimal', list: true, required: true, description: 'Share of each SA1\'s persons inside the area, 0 to 1, in the order of sa1.' },
      shareLow: { kind: 'decimal', list: true, description: 'Low bound of each share: Mesh Blocks wholly inside only.' },
      shareHigh: { kind: 'decimal', list: true, description: 'High bound of each share: every Mesh Block the area touches.' },
      dataset: { kind: 'iri', list: true, description: 'Only these qb:DataSets, such as https://example.org/asgs/stat/dataset/census2021-assistance. Default all.' } },
  },
  'area-age-bands': {
    description: 'Persons aged 65 and over, 75 and over, and 85 and over in a study area, from Census 2021 G04 five-year groups: per band, estimate, low and high as in area-counts. The study area is the same sa1, share, shareLow and shareHigh lists.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs.' },
      share: { kind: 'decimal', list: true, required: true, description: 'Share of each SA1\'s persons inside the area, 0 to 1.' },
      shareLow: { kind: 'decimal', list: true, description: 'Low bound of each share.' },
      shareHigh: { kind: 'decimal', list: true, description: 'High bound of each share.' } },
  },
  'area-seifa-deciles': {
    description: 'Persons in a study area by the SEIFA 2021 decile of their SA2: per index and decile, the sum of Census 2021 G01 persons × share (estimate, low, high as in area-counts) and the number of SA1s. SEIFA is published per SA2, so a decile is not apportioned. The study area is the same sa1, share, shareLow and shareHigh lists.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs.' },
      share: { kind: 'decimal', list: true, required: true, description: 'Share of each SA1\'s persons inside the area, 0 to 1.' },
      shareLow: { kind: 'decimal', list: true, description: 'Low bound of each share.' },
      shareHigh: { kind: 'decimal', list: true, description: 'High bound of each share.' },
      index: { kind: 'iri', list: true, description: 'Only these SEIFA indexes, such as https://example.org/asgs/class/seifa/IRSD. Default all four.' } },
  },
  'places-points': {
    description: 'Every place of the given classes that has a point, as rows of (place, class, wkt), for the map and the study area counts. The WKT is POINT(lon lat). Names come from the label cache.',
    params: { class: { kind: 'iri', list: true, required: true, description: 'Place classes, such as https://example.org/asgs/places/def#AgedCareService and https://example.org/asgs/places/def#School.' } },
  },
  'labels': {
    description: 'Names of IRIs by skos:prefLabel, rdfs:label, dcterms:title or schema:name, as rows of (iri, p, label): the fallback of the page\'s label cache for an IRI the cache does not hold, such as a Mesh Block.',
    params: { iri: { kind: 'iri', list: true, required: true, description: 'IRIs, such as https://example.org/asgs/ed4/sa2/101021007.' } },
  },
  'labels-export': {
    description: 'Every name in the KG by skos:prefLabel, rdfs:label, dcterms:title or schema:name, except G-NAF addresses and Mesh Blocks of either edition, whose label is their code (CONSTRUCT): the input of the label cache (rdf-label-cache) that the page reads names from. No parameters.',
    params: {},
  },
  'study-area-of-source': {
    description: 'The stored study area derived from a source such as a hazard (CONSTRUCT): every triple in the named graph of the area that is prov:wasDerivedFrom the source, with its SA1 shares and the weights step that made them. Nothing when no area of the source is stored. Decision dr-hazard-area-weights-stored.',
    params: { source: { kind: 'iri', required: true, description: 'The source IRI, such as https://example.org/asgs/hazard/bom-tc/AU201011_14U.' } },
  },
  'area-priority-facts': {
    description: 'The facts the priority SA1 rule set reads, for a list of Ed3 SA1s such as a study area\'s (CONSTRUCT): each SA1\'s share of persons aged 75 and over, needing assistance, and speaking English not well or not at all, its state, its state\'s 90th percentile of each share, and its adjacent SA1s. From the graph that pattern/study/jobs/sa1-priority.json writes. Package dr-srl-priority-clusters.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs, such as https://example.org/asgs/ed3/sa1/31801148401.' } },
  },
  'area-weights': {
    description: 'A drawn study area and the share of each Ed3 (2021) SA1\'s Census persons inside it, as N-Triples: a study:StudyArea with its title and geometry, and per SA1 a study:RegionShare with share, shareLow, shareHigh and meshBlockPersons. Ed4 Mesh Blocks inside the polygon weigh 1, those on its edge the share of their G-NAF addresses inside. The shares are the sa1, share, shareLow and shareHigh arguments of the area-* queries. About 3 s for a suburb.',
    params: { wkt: s('The area as WKT POLYGON or MULTIPOLYGON, longitude then latitude, no CRS, such as POLYGON((149.12 -35.27, 149.14 -35.27, 149.13 -35.29, 149.12 -35.27)).', { required: true }),
      name: s('The area\'s title.', { required: true }) },
  },
  'ed3-sa2-sa1s': {
    description: 'The Ed3 (2021) SA1s of one Ed3 SA2, by skos:broader. For a study area that is a whole Ed3 SA2, and for the area-counts checks.',
    params: { sa2: { kind: 'iri', required: true, description: 'The Ed3 SA2 IRI, such as https://example.org/asgs/ed3/sa2/101021007.' } },
  },
  'area-focus': {
    description: 'Vulnerable persons per Ed3 (2021) SA1 of a study area, for the focus map. focus is aged75 (Census 2021 G04, 75 and over), assistance (G18, all ages) or english (G13 total speaking English not well or not at all). Per SA1: share, persons, inside (persons × share), and the Ed4 SA1 of the same code (ed4, its fid, km2 as Albers area, and minLon, minLat, maxLon, maxLat). An Ed3 SA1 with no Ed4 SA1 of its code is left out. The study area is the same sa1, share, shareLow and shareHigh lists as area-counts.',
    params: { focus: s('aged75, assistance or english.', { required: true }),
      sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs, such as https://example.org/asgs/ed3/sa1/31801148401.' },
      share: { kind: 'decimal', list: true, required: true, description: 'Share of each SA1\'s persons inside the area, 0 to 1, in the order of sa1.' },
      shareLow: { kind: 'decimal', list: true, description: 'Low bound of each share (unused here; accepted so the area-counts arguments fit).' },
      shareHigh: { kind: 'decimal', list: true, description: 'High bound of each share (unused here; accepted so the area-counts arguments fit).' } },
  },
  'area-health-conditions': {
    description: 'Persons with each type of long-term health condition in a study area, from Census 2021 GCP G19 (dataset census2021-health-conditions, decision stats-g19-health-conditions-dataset): per condition item, estimate = sum(value × share), low and high with the low and high shares, regions the number of SA1s with a value; total is true for the G19 persons total (stat:TableTotal). A person can report several conditions, so the items do not sum to the total. The study area is the same sa1, share, shareLow and shareHigh lists as area-counts. IRIs only: names come from the label cache.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs, such as https://example.org/asgs/ed3/sa1/31801148401.' },
      share: { kind: 'decimal', list: true, required: true, description: 'Share of each SA1\'s persons inside the area, 0 to 1, in the order of sa1.' },
      shareLow: { kind: 'decimal', list: true, description: 'Low bound of each share.' },
      shareHigh: { kind: 'decimal', list: true, description: 'High bound of each share.' } },
  },
  'area-sa1-centroids': {
    description: 'The centroid of each Ed3 (2021) SA1, for the catchments of evacuation centres (decision dr-centre-catchment-nearest): the Ed4 SA1 it maps to (asgs:mapsTo), that SA1\'s fid, and geof:centroid of its geometry as WKT in EPSG:7844 (latitude first). Ed4 shapes stand in for the Ed3 ones, as in area-focus; an Ed3 SA1 with no asgs:mapsTo is left out.',
    params: { sa1: { kind: 'iri', list: true, required: true, description: 'Ed3 SA1 IRIs, such as https://example.org/asgs/ed3/sa1/30603116121.' } },
  },
  'mesh-block-persons': {
    description: 'Census 2021 persons of Ed4 Mesh Blocks by fid, for the SA1s a road closure cuts off (package dr-isolated-sa1s): per fid the Ed4 Mesh Block, the Ed3 SA1 with the code of its Ed4 SA1, its persons (Ed3 Mesh Block persons × RATIO_FROM_TO of CG_MB_2021_MB_2026, as pattern/travel does), and the SA1\'s G01 persons. The fid is the row of mb.parquet in release ed4-pattern-1, as in the travel files.',
    params: { fid: { kind: 'integer', list: true, required: true, description: 'Ed4 Mesh Block fids, such as 57444.' } },
  },
  'resource-describe': {
    description: 'Every triple about one resource, as rows of (p, o), at most 500, with term types, datatypes and languages. For a record view of a dataset, an etl run, a job output file or a source download; names of the IRIs come from the label cache.',
    params: { resource: { kind: 'iri', required: true, description: 'The resource IRI, such as https://example.org/asgs/ed4/run/20261207T060700Z/gcp-assistance.' } },
  },
  'provenance-of': {
    description: 'Where datasets or named graphs came from, from the prov graph of the releases: per entity its publisher, license, page (dcterms:source) and temporal; per job output file it was derived from, the sqlib etl run that wrote it (job, started, ended, rows, plan as a pm package, sqlib commit, decisions as space-separated pm decision IRIs) and the source download the run read (source, sourceUrl, sha256, bytes). One row per entity, file and source; an entity with no links gives one row of its own fields. Titles, publishers and licences come from the label cache. Datasets are qb:DataSet IRIs such as https://example.org/asgs/stat/dataset/census2021-assistance; graphs are https://example.org/asgs/ed4/graph/<name>.',
    params: { entity: { kind: 'iri', list: true, required: true, description: 'Dataset or named graph IRIs, such as https://example.org/asgs/stat/dataset/census2021-assistance.' } },
  },
  'source-runs': {
    description: 'The sqlib etl runs that read each source download (prov:used, followed backwards), with the job each ran: rows of (source, run, job). Sources are the download entities of the prov graph, such as https://example.org/asgs/ed4/source/8165DC08.xlsx; a run\'s record comes from resource-describe, and its name from the label cache.',
    params: { source: { kind: 'iri', list: true, required: true, description: 'Source download IRIs, such as https://example.org/asgs/ed4/source/8165DC08.xlsx.' } },
  },
  'pattern-export-rdf': {
    description: 'RDF of the given features and their geometry nodes (CONSTRUCT): every triple about them. The one result that carries WKT.',
    params: { iris: { kind: 'iri', list: true, required: true, description: 'Feature IRIs.' } },
  },
};

/** The final text of every query, by name, without comment lines. */
export function texts() {
  const dir = join(here, 'queries');
  const map = new Map();
  // Comment lines stay in the files; the stored text has none, and the description says what it does.
  for (const f of readdirSync(dir).filter(f => f.endsWith('.rq')).sort())
    map.set(f.slice(0, -3), readFileSync(join(dir, f), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n').replace(/^\n+/, ''));
  return map;
}

async function call(method, path, body) {
  const res = await fetch(api + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status === 404 && method === 'GET') return null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
const at = id => encodeURIComponent(id);
/** JSON with sorted keys, so a tool read back from sqlib compares equal. */
const canon = v => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x);

async function ensure(path, body) {
  if (await call('GET', `${path}/${at(body.id)}`)) return 'unchanged';
  await call('POST', path, body);
  return 'created';
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const report = {};
  report.backend = await ensure('/backends', {
    id: BACKEND, name: 'ASGS pattern (Fuseki with Lucene)', backendType: 'http',
    endpoint: FUSEKI, queryMethod: 'post',
    description: 'Jena Fuseki (Kurrawong fork) with the ASGS pattern release and its SHACL Lucene indexes "reference" and "instance".',
  });
  report.library = await ensure('/libraries', {
    id: LIBRARY, name: 'ASGS spatial KG pattern',
    description: 'Search, facets, viewport fids, counts by cell and by area, feature detail and RDF export for the spatial KG pattern.',
    defaultBackend: BACKEND,
  });
  const lib = await call('GET', `/libraries/${at(LIBRARY)}`);
  if (lib.slug !== SLUG) {
    await call('PUT', `/libraries/${at(LIBRARY)}`, { slug: SLUG });
    report.slug = 'set';
  }
  report.queries = {};
  for (const [name, text] of texts()) {
    const id = queryId(name);
    let outcome = await ensure('/queries', {
      id, name, description: TOOLS[name]?.description, isPartOf: [LIBRARY], defaultBackend: BACKEND,
    });
    const description = TOOLS[name]?.description;
    const stored = await call('GET', `/queries/${at(id)}`);
    if (description && stored?.description !== description) {
      await call('PUT', `/queries/${at(id)}`, { description });
      if (outcome === 'unchanged') outcome = 'described';
    }
    const tool = { name, ...TOOLS[name] };
    const versions = (await call('GET', `/queries/${at(id)}/versions`)) ?? [];
    const current = versions.at(-1);
    if (!current || current.queryString !== text || canon(current.tool ?? null) !== canon(tool)) {
      await call('POST', `/queries/${at(id)}/versions`, {
        queryVersion: { queryString: text, comment: 'pattern/kg/bootstrap.mjs', tool },
      });
      if (outcome === 'unchanged') outcome = 'versioned';
    }
    report.queries[name] = outcome;
  }
  const names = new Set(texts().keys());
  const all = (await call('GET', `/queries/?library=${at(LIBRARY)}&limit=500`)) ?? [];
  for (const q of all.items ?? all) {
    if (q.id?.startsWith(queryId('')) && !names.has(q.name)) {
      await call('DELETE', `/queries/${at(q.id)}`);
      report.queries[q.name] = 'deleted';
    }
  }
  console.log(JSON.stringify(report, null, 2));
}
