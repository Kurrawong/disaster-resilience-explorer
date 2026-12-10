// The stored form of a hazard area's weights (decision dr-hazard-area-weights-stored): area.nt in the
// named graph of the study area, with the hazard it was derived from and the weights step as a
// study:Step, gzipped N-Quads for `just pattern::index`.
//
//   node store-area.mjs <area.geojson> <area.nt> <report.json> <started> <ended> <commit> <out.nq.gz>
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const [geojson, nt, report, started, ended, commit, out] = process.argv.slice(2);
const hazard = JSON.parse(readFileSync(geojson, 'utf8')).features[0].properties.hazard;
if (!hazard) { console.error(`${geojson}: no hazard property; nothing stored`); process.exit(0); }
const lines = readFileSync(nt, 'utf8').split('\n').filter(Boolean);
const area = /^<([^>]+)> <http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#type> <https:\/\/example\.org\/asgs\/study\/def#StudyArea> \.$/m
  .exec(lines.join('\n'))?.[1];
if (!area) throw new Error(`${nt}: no study:StudyArea`);
const job = JSON.parse(readFileSync(report, 'utf8')).job;
const PROV = 'http://www.w3.org/ns/prov#', S = 'https://example.org/asgs/study/def#';
const XSD = 'http://www.w3.org/2001/XMLSchema#', step = `${area}/step/weights`;
const plan = `https://github.com/Kurrawong/disaster-resilience-explorer/blob/${commit}/pattern/study/jobs/area-weights.json`;
const extra = [
  `<${area}> <${PROV}wasDerivedFrom> <${hazard}> .`,
  `<${step}> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <${PROV}Activity> .`,
  `<${step}> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <${S}Step> .`,
  `<${step}> <http://purl.org/dc/terms/title> "Mesh Block weights" .`,
  `<${step}> <${S}order> "0"^^<${XSD}integer> .`,
  `<${step}> <${PROV}used> <${area}> .`,
  `<${step}> <${PROV}used> <${plan}> .`,
  `<${step}> <${S}plan> <${plan}> .`,
  `<${step}> <${S}planHash> "${job.textHash}" .`,
  `<${step}> <${PROV}startedAtTime> "${started}"^^<${XSD}dateTime> .`,
  `<${step}> <${PROV}endedAtTime> "${ended}"^^<${XSD}dateTime> .`,
];
const quads = [...lines, ...extra].map((l) => `${l.replace(/ \.$/, '')} <${area}> .`);
writeFileSync(out, gzipSync(quads.join('\n') + '\n'));
console.error(`${out}: ${quads.length} quads in <${area}>`);
