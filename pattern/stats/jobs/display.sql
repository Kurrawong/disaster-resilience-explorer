-- Display files for the Area Brief statistics map (choice C2 of pattern/stacks/stats-viewer.md,
-- decision stats-display-parquet): per dataset and Ed4 level one Parquet file keyed by Ed4 fid,
-- one column per item and measure, with the Ed4 estimate; per level the region weights; the Mesh
-- Block dot pool; and the column list. The KG keeps the observations on their Ed3 regions; these
-- files are a display product, marked as estimates as the SOP files are.
--
-- Estimate at a published level (Census SA1 and SA2, CABEE, ERP, building approvals and SEIFA SA2,
-- MORT SA3): for a measure of stat:kind count, the sum of value x RATIO_FROM_TO over the Ed3 rows
-- into the Ed4 region; otherwise the value of the Ed3 region with the largest ratio, where that is
-- 0.5 or more (asgs:mapsTo). SA3, SA4 and state values of a count are sums of the Ed4 values one
-- level down from the finest published level, through the release's parent codes
-- (stats-viewer-published-level). den is the table total estimated the same way.
--
-- Files written to out/display/ (build.sh copies them to the release and the stacks directory):
--   <dataset>-<level>.parquet  fid, one column per item.measure, den
--   regions-<level>.parquet    fid, parent (fid one level up), rows, q (worst quality 1 Good,
--                              2 Acceptable, 3 Poor), persons (G01), km2, popkm2 (area of the Mesh
--                              Blocks with usual residents), npool (points of the region in dots.parquet)
--   dots.parquet               s (Ed4 SA1 fid), x, y: one point per about 10 usual residents,
--                              random inside populated Mesh Blocks, by SA1 code; row groups of 8192
--   columns.json               dataset, level, file, col, item, measure, kind, aus, ausDen
-- The rows the job returns describe each file for the prov sidecar.
LOAD spatial;
SELECT setseed(0.42);

CREATE TEMP TABLE vocab AS
SELECT regexp_extract(line, '^<([^>]+)>', 1) AS s, regexp_extract(line, '^<[^>]+> <([^>]+)>', 1) AS p,
       regexp_extract(line, '^<[^>]+> <[^>]+> "([^"]*)"', 1) AS o
FROM read_csv('out/rdf/vocab-stats.nt', columns = {'line': 'VARCHAR'}, delim = '\x01', header = false, quote = '', escape = '');
CREATE TEMP TABLE kinds AS SELECT s AS measure, o AS kind FROM vocab WHERE p = 'https://example.org/asgs/stat/def#kind';

CREATE TEMP TABLE reg AS
SELECT 'sa1' AS lv, code, fid, parent FROM read_parquet('data/ed4-sa1.parquet')
UNION ALL SELECT 'sa2', code, fid, parent FROM read_parquet('data/ed4-sa2.parquet')
UNION ALL SELECT 'sa3', code, fid, parent FROM read_parquet('data/ed4-sa3.parquet')
UNION ALL SELECT 'sa4', code, fid, left(code, 1) FROM read_parquet('data/ed4-sa4.parquet')
UNION ALL SELECT 'ste', code, fid, NULL FROM read_parquet('data/ed4-ste.parquet');
CREATE TEMP TABLE up AS
SELECT c.lv, c.fid, p.fid AS pfid, p.lv AS plv FROM reg c JOIN reg p
  ON p.code = c.parent AND p.lv = CASE c.lv WHEN 'sa1' THEN 'sa2' WHEN 'sa2' THEN 'sa3' WHEN 'sa3' THEN 'sa4' WHEN 'sa4' THEN 'ste' END;

CREATE TEMP TABLE cg AS
SELECT 'sa1' AS lv, 'https://example.org/asgs/ed3/sa1/' || SA1_CODE_2021 AS ed3, SA1_CODE_2026 AS code, CAST(RATIO_FROM_TO AS DOUBLE) AS r, INDIV_TO_REGION_QLTY_INDICATOR AS q
FROM read_csv('data/CG_SA1_2021_SA1_2026.csv', all_varchar = true, header = true) WHERE SA1_CODE_2026 IS NOT NULL
UNION ALL SELECT 'sa2', 'https://example.org/asgs/ed3/sa2/' || SA2_CODE_2021, SA2_CODE_2026, CAST(RATIO_FROM_TO AS DOUBLE), INDIV_TO_REGION_QLTY_INDICATOR
FROM read_csv('data/CG_SA2_2021_SA2_2026.csv', all_varchar = true, header = true) WHERE SA2_CODE_2026 IS NOT NULL
UNION ALL SELECT 'sa3', 'https://example.org/asgs/ed3/sa3/' || SA3_CODE_2021, SA3_CODE_2026, CAST(RATIO_FROM_TO AS DOUBLE), INDIV_TO_REGION_QLTY_INDICATOR
FROM read_csv('data/CG_SA3_2021_SA3_2026.csv', all_varchar = true, header = true) WHERE SA3_CODE_2026 IS NOT NULL;
CREATE TEMP TABLE cgf AS
SELECT cg.lv, cg.ed3, reg.fid, cg.r, CASE cg.q WHEN 'Poor' THEN 3 WHEN 'Acceptable' THEN 2 ELSE 1 END AS q
FROM cg JOIN reg ON reg.lv = cg.lv AND reg.code = cg.code;

CREATE TEMP TABLE obs AS
SELECT dataset, region AS ed3, split_part(split_part(region, '/ed3/', 2), '/', 1) AS lv,
       regexp_replace(coalesce(split_part(item, '/class/', 2), 'all'), '[^A-Za-z0-9]+', '_', 'g') || '.' || split_part(measure, '/measure/', 2) AS col,
       item, measure, CAST(value AS DOUBLE) AS v, coalesce(type = 'https://example.org/asgs/stat/def#TableTotal', false) AS total
FROM read_parquet('out/long/*.parquet', union_by_name = true)
WHERE dataset NOT LIKE '%census2021-mesh-blocks';

-- Published levels: apportioned counts, mapsTo values for the other kinds.
CREATE TEMP TABLE pub AS
SELECT o.dataset, cgf.lv, cgf.fid, o.col, any_value(o.item) AS item, any_value(o.measure) AS measure, any_value(k.kind) AS kind,
       CASE WHEN any_value(k.kind) = 'count' THEN sum(o.v * cgf.r) ELSE arg_max(o.v, cgf.r) FILTER (WHERE cgf.r >= 0.5) END AS est
FROM obs o JOIN cgf ON cgf.ed3 = o.ed3 JOIN kinds k ON k.measure = o.measure
WHERE NOT o.total
GROUP BY ALL;
CREATE TEMP TABLE pubden AS
SELECT o.dataset, cgf.lv, cgf.fid, sum(o.v * cgf.r) AS den
FROM obs o JOIN cgf ON cgf.ed3 = o.ed3 WHERE o.total GROUP BY ALL;

-- Sums up the levels a dataset does not publish, counts only, from its finest published level of SA2 and SA3.
CREATE TEMP TABLE base AS SELECT dataset, min(lv) FILTER (WHERE lv IN ('sa2', 'sa3')) AS lv FROM pub GROUP BY ALL;
CREATE TEMP TABLE est AS SELECT dataset, lv, fid, col, item, measure, kind, est FROM pub;
CREATE TEMP TABLE den AS SELECT * FROM pubden;
INSERT INTO est SELECT e.dataset, u.plv, u.pfid, e.col, any_value(e.item), any_value(e.measure), 'count', sum(e.est)
  FROM est e JOIN base b ON b.dataset = e.dataset AND b.lv = e.lv JOIN up u ON u.lv = e.lv AND u.fid = e.fid
  WHERE e.kind = 'count' AND e.lv = 'sa2' GROUP BY ALL;
INSERT INTO den SELECT d.dataset, u.plv, u.pfid, sum(d.den) FROM den d JOIN base b ON b.dataset = d.dataset AND b.lv = d.lv
  JOIN up u ON u.lv = d.lv AND u.fid = d.fid WHERE d.lv = 'sa2' GROUP BY ALL;
INSERT INTO est SELECT e.dataset, u.plv, u.pfid, e.col, any_value(e.item), any_value(e.measure), 'count', sum(e.est)
  FROM est e JOIN up u ON u.lv = e.lv AND u.fid = e.fid
  WHERE e.kind = 'count' AND e.lv = 'sa3' AND NOT EXISTS (SELECT 1 FROM pub p WHERE p.dataset = e.dataset AND p.lv = 'sa4') GROUP BY ALL;
INSERT INTO den SELECT d.dataset, u.plv, u.pfid, sum(d.den) FROM den d JOIN up u ON u.lv = d.lv AND u.fid = d.fid WHERE d.lv = 'sa3' GROUP BY ALL;
INSERT INTO est SELECT e.dataset, u.plv, u.pfid, e.col, any_value(e.item), any_value(e.measure), 'count', sum(e.est)
  FROM est e JOIN up u ON u.lv = e.lv AND u.fid = e.fid WHERE e.kind = 'count' AND e.lv = 'sa4' GROUP BY ALL;
INSERT INTO den SELECT d.dataset, u.plv, u.pfid, sum(d.den) FROM den d JOIN up u ON u.lv = d.lv AND u.fid = d.fid WHERE d.lv = 'sa4' GROUP BY ALL;

-- Region weights: Ed3 rows and worst quality, G01 persons, area, and area of populated Mesh Blocks.
-- A Mesh Block's area is its area in degrees scaled at its mid latitude (111.320 km per degree of
-- longitude at the equator, 110.574 km per degree of latitude): the sandbox locks the axis-order
-- setting that ST_Area_Spheroid needs, and a Mesh Block spans too little latitude for it to matter.
CREATE TEMP TABLE mb4 AS
WITH cgm AS (
  SELECT MB_CODE_2021 AS ed3, MB_CODE_2026 AS code, CAST(RATIO_FROM_TO AS DOUBLE) AS r
  FROM read_csv('data/CG_MB_2021_MB_2026.csv', all_varchar = true, header = true) WHERE MB_CODE_2026 IS NOT NULL
),
p3 AS (SELECT split_part(region, '/mb/', 2) AS ed3, CAST(value AS DOUBLE) AS v FROM read_parquet('out/long/mb-counts.parquet') WHERE measure LIKE '%/persons'),
p4 AS (SELECT cgm.code, sum(p3.v * cgm.r) AS persons FROM cgm JOIN p3 USING (ed3) GROUP BY ALL)
SELECT m.fid, m.code, m.parent AS sa1, m.geometry::GEOMETRY AS geometry, m.bbox,
       ST_Area(m.geometry::GEOMETRY) * 111.320 * 110.574 * cos(radians((m.bbox.ymin + m.bbox.ymax) / 2)) AS km2, coalesce(p4.persons, 0) AS persons
FROM read_parquet('data/mb.parquet') m LEFT JOIN p4 USING (code) WHERE m.geometry IS NOT NULL;
CREATE TEMP TABLE w AS
SELECT r.lv, r.fid, sum(m.km2) AS km2, sum(m.km2) FILTER (WHERE m.persons >= 0.5) AS popkm2
FROM mb4 m JOIN reg r ON r.lv = 'sa1' AND r.code = m.sa1 GROUP BY ALL;
INSERT INTO w SELECT u.plv, u.pfid, sum(w.km2), sum(w.popkm2) FROM w JOIN up u ON u.lv = w.lv AND u.fid = w.fid WHERE w.lv = 'sa1' GROUP BY ALL;
INSERT INTO w SELECT u.plv, u.pfid, sum(w.km2), sum(w.popkm2) FROM w JOIN up u ON u.lv = w.lv AND u.fid = w.fid WHERE w.lv = 'sa2' GROUP BY ALL;
INSERT INTO w SELECT u.plv, u.pfid, sum(w.km2), sum(w.popkm2) FROM w JOIN up u ON u.lv = w.lv AND u.fid = w.fid WHERE w.lv = 'sa3' GROUP BY ALL;
INSERT INTO w SELECT u.plv, u.pfid, sum(w.km2), sum(w.popkm2) FROM w JOIN up u ON u.lv = w.lv AND u.fid = w.fid WHERE w.lv = 'sa4' GROUP BY ALL;
CREATE TEMP TABLE rq AS
SELECT lv, fid, count(*) AS rows, max(q) AS q FROM cgf GROUP BY ALL;
INSERT INTO rq SELECT u.plv, u.pfid, sum(rq.rows), max(rq.q) FROM rq JOIN up u ON u.lv = rq.lv AND u.fid = rq.fid WHERE rq.lv = 'sa3' GROUP BY ALL;
INSERT INTO rq SELECT u.plv, u.pfid, sum(rq.rows), max(rq.q) FROM rq JOIN up u ON u.lv = rq.lv AND u.fid = rq.fid WHERE rq.lv = 'sa4' GROUP BY ALL;
CREATE TEMP TABLE regions AS
SELECT r.lv, r.fid, u.pfid AS parent, rq.rows, rq.q, e.est AS persons, w.km2, w.popkm2
FROM reg r LEFT JOIN up u ON u.lv = r.lv AND u.fid = r.fid LEFT JOIN rq ON rq.lv = r.lv AND rq.fid = r.fid
LEFT JOIN w ON w.lv = r.lv AND w.fid = r.fid
LEFT JOIN est e ON e.lv = r.lv AND e.fid = r.fid AND e.dataset = 'https://example.org/asgs/stat/dataset/census2021-persons'
;

-- Dot pool: about one point per 10 usual residents (1 to 30 per Mesh Block), random inside the
-- Mesh Block polygon; a Mesh Block where no random point fell gets its point on surface.
CREATE TEMP TABLE pool AS
WITH m AS (
  SELECT m.fid, m.sa1, m.geometry, m.bbox AS b, greatest(1, least(30, CAST(round(m.persons / 10) AS INTEGER))) AS k
  FROM mb4 m WHERE m.persons >= 0.5
),
c AS (
  SELECT m.fid, m.sa1, m.k, m.geometry,
         ST_Point(m.b.xmin + random() * (m.b.xmax - m.b.xmin), m.b.ymin + random() * (m.b.ymax - m.b.ymin)) AS pt
  FROM m, range(0, 3 * 30) t(i) WHERE t.i < 3 * m.k
),
inside AS (
  SELECT fid, sa1, k, pt, row_number() OVER (PARTITION BY fid) AS n FROM c WHERE ST_Contains(geometry, pt)
)
SELECT fid, sa1, pt FROM inside WHERE n <= k
UNION ALL
SELECT m.fid, m.sa1, ST_PointOnSurface(m.geometry) FROM m WHERE m.fid NOT IN (SELECT fid FROM inside);
COPY (SELECT r.fid::INTEGER AS s, ST_X(p.pt)::FLOAT AS x, ST_Y(p.pt)::FLOAT AS y FROM pool p JOIN reg r ON r.lv = 'sa1' AND r.code = p.sa1 ORDER BY p.sa1, p.fid)
  TO 'out/display/dots.parquet' (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 8192);
CREATE TEMP TABLE np AS SELECT 'sa1' AS lv, r.fid, count(*) AS n FROM pool p JOIN reg r ON r.lv = 'sa1' AND r.code = p.sa1 GROUP BY ALL;
INSERT INTO np SELECT u.plv, u.pfid, sum(np.n) FROM np JOIN up u ON u.lv = np.lv AND u.fid = np.fid WHERE np.lv = 'sa1' GROUP BY ALL;
INSERT INTO np SELECT u.plv, u.pfid, sum(np.n) FROM np JOIN up u ON u.lv = np.lv AND u.fid = np.fid WHERE np.lv = 'sa2' GROUP BY ALL;
INSERT INTO np SELECT u.plv, u.pfid, sum(np.n) FROM np JOIN up u ON u.lv = np.lv AND u.fid = np.fid WHERE np.lv = 'sa3' GROUP BY ALL;
INSERT INTO np SELECT u.plv, u.pfid, sum(np.n) FROM np JOIN up u ON u.lv = np.lv AND u.fid = np.fid WHERE np.lv = 'sa4' GROUP BY ALL;
COPY (SELECT g.fid, g.parent, g.rows, g.q, g.persons, g.km2, g.popkm2, coalesce(np.n, 0) AS npool FROM regions g LEFT JOIN np ON np.lv = g.lv AND np.fid = g.fid WHERE g.lv = 'sa1' ORDER BY g.fid)
  TO 'out/display/regions-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT g.fid, g.parent, g.rows, g.q, g.persons, g.km2, g.popkm2, coalesce(np.n, 0) AS npool FROM regions g LEFT JOIN np ON np.lv = g.lv AND np.fid = g.fid WHERE g.lv = 'sa2' ORDER BY g.fid)
  TO 'out/display/regions-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT g.fid, g.parent, g.rows, g.q, g.persons, g.km2, g.popkm2, coalesce(np.n, 0) AS npool FROM regions g LEFT JOIN np ON np.lv = g.lv AND np.fid = g.fid WHERE g.lv = 'sa3' ORDER BY g.fid)
  TO 'out/display/regions-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT g.fid, g.parent, g.rows, g.q, g.persons, g.km2, g.popkm2, coalesce(np.n, 0) AS npool FROM regions g LEFT JOIN np ON np.lv = g.lv AND np.fid = g.fid WHERE g.lv = 'sa4' ORDER BY g.fid)
  TO 'out/display/regions-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT g.fid, g.parent, g.rows, g.q, g.persons, g.km2, g.popkm2, coalesce(np.n, 0) AS npool FROM regions g LEFT JOIN np ON np.lv = g.lv AND np.fid = g.fid WHERE g.lv = 'ste' ORDER BY g.fid)
  TO 'out/display/regions-ste.parquet' (FORMAT parquet, COMPRESSION zstd);

COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-occupation-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-occupation-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-occupation-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-occupation-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-occupation' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-occupation-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-industry-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-industry-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-industry-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-industry-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-industry' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-industry-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-english-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-english-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-english-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-english-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-language-english' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-language-english-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-ancestry-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-ancestry-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-ancestry-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-ancestry-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-ancestry' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-ancestry-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-age-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-age-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-age-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-age-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-age' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-age-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-assistance-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-assistance-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-assistance-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-assistance-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-assistance' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-assistance-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa1') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa1') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-persons-sa1.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-persons-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-persons-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-persons-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/census2021-persons' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/census2021-persons-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/cabee-2025-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/cabee-2025-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/cabee-2025-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/cabee-2025' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/cabee-2025-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/erp-2025-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/erp-2025-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/erp-2025-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/erp-2025' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/erp-2025-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/building-approvals-2025-26-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/building-approvals-2025-26-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/building-approvals-2025-26-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/building-approvals-2025-26' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/building-approvals-2025-26-ste.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/seifa-2021' AND lv = 'sa2') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/seifa-2021' AND lv = 'sa2') USING (fid) ORDER BY fid)
  TO 'out/display/seifa-2021-sa2.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'sa3') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'sa3') USING (fid) ORDER BY fid)
  TO 'out/display/mort-2020-2024-sa3.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'sa4') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'sa4') USING (fid) ORDER BY fid)
  TO 'out/display/mort-2020-2024-sa4.parquet' (FORMAT parquet, COMPRESSION zstd);
COPY (SELECT * FROM (PIVOT (SELECT fid, col, est FROM est WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'ste') ON col USING first(est) GROUP BY fid)
  LEFT JOIN (SELECT fid, den FROM den WHERE dataset = 'https://example.org/asgs/stat/dataset/mort-2020-2024' AND lv = 'ste') USING (fid) ORDER BY fid)
  TO 'out/display/mort-2020-2024-ste.parquet' (FORMAT parquet, COMPRESSION zstd);

-- Column list with the Australian value of each column (the sum over Ed4 SA2s, or SA3s for MORT;
-- empty for a kind other than count) and of the table total.
CREATE TEMP TABLE files AS SELECT * FROM (VALUES
    ('census2021-occupation', 'sa1'),
    ('census2021-occupation', 'sa2'),
    ('census2021-occupation', 'sa3'),
    ('census2021-occupation', 'sa4'),
    ('census2021-occupation', 'ste'),
    ('census2021-industry', 'sa1'),
    ('census2021-industry', 'sa2'),
    ('census2021-industry', 'sa3'),
    ('census2021-industry', 'sa4'),
    ('census2021-industry', 'ste'),
    ('census2021-language', 'sa1'),
    ('census2021-language', 'sa2'),
    ('census2021-language', 'sa3'),
    ('census2021-language', 'sa4'),
    ('census2021-language', 'ste'),
    ('census2021-language-english', 'sa1'),
    ('census2021-language-english', 'sa2'),
    ('census2021-language-english', 'sa3'),
    ('census2021-language-english', 'sa4'),
    ('census2021-language-english', 'ste'),
    ('census2021-ancestry', 'sa1'),
    ('census2021-ancestry', 'sa2'),
    ('census2021-ancestry', 'sa3'),
    ('census2021-ancestry', 'sa4'),
    ('census2021-ancestry', 'ste'),
    ('census2021-age', 'sa1'),
    ('census2021-age', 'sa2'),
    ('census2021-age', 'sa3'),
    ('census2021-age', 'sa4'),
    ('census2021-age', 'ste'),
    ('census2021-assistance', 'sa1'),
    ('census2021-assistance', 'sa2'),
    ('census2021-assistance', 'sa3'),
    ('census2021-assistance', 'sa4'),
    ('census2021-assistance', 'ste'),
    ('census2021-persons', 'sa1'),
    ('census2021-persons', 'sa2'),
    ('census2021-persons', 'sa3'),
    ('census2021-persons', 'sa4'),
    ('census2021-persons', 'ste'),
    ('cabee-2025', 'sa2'),
    ('cabee-2025', 'sa3'),
    ('cabee-2025', 'sa4'),
    ('cabee-2025', 'ste'),
    ('erp-2025', 'sa2'),
    ('erp-2025', 'sa3'),
    ('erp-2025', 'sa4'),
    ('erp-2025', 'ste'),
    ('building-approvals-2025-26', 'sa2'),
    ('building-approvals-2025-26', 'sa3'),
    ('building-approvals-2025-26', 'sa4'),
    ('building-approvals-2025-26', 'ste'),
    ('seifa-2021', 'sa2'),
    ('mort-2020-2024', 'sa3'),
    ('mort-2020-2024', 'sa4'),
    ('mort-2020-2024', 'ste')
  ) t(ds, lv);
CREATE TEMP TABLE cols AS
SELECT f.ds AS dataset, f.lv AS level, f.ds || '-' || f.lv || '.parquet' AS file, e.col, any_value(e.item) AS item, any_value(e.measure) AS measure, any_value(e.kind) AS kind
FROM files f JOIN est e ON e.dataset = 'https://example.org/asgs/stat/dataset/' || f.ds AND e.lv = f.lv GROUP BY ALL;
COPY (
  SELECT c.*, a.aus, (SELECT sum(den) FROM den d WHERE d.dataset = 'https://example.org/asgs/stat/dataset/' || c.dataset AND d.lv = 'ste') AS ausDen
  FROM cols c LEFT JOIN (SELECT dataset, col, sum(est) AS aus FROM est WHERE lv = 'ste' GROUP BY ALL) a
    ON a.dataset = 'https://example.org/asgs/stat/dataset/' || c.dataset AND a.col = c.col
  ORDER BY dataset, level, col
) TO 'out/display/columns.json' (FORMAT json, ARRAY true);

SELECT 'https://example.org/asgs/ed4/release/ed4-stats-1/display/' || ds || '-' || lv || '.parquet' AS file,
       'https://example.org/asgs/stat/dataset/' || ds AS dataset, lv AS level
FROM files ORDER BY 1
