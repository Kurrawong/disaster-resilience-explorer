-- Study-area weights (package dr-polygon-mesh-block-weights, decision dr-apportion-by-mesh-block): the
-- share of each Ed3 (2021) SA1's persons that lives inside the polygon in area.geojson, with a low
-- and a high bound.
--
-- 1. Candidate Ed4 Mesh Blocks: those whose bbox meets the polygon's bbox.
-- 2. Each is inside (weight 1), edge or outside (weight 0) by the share of its area in the exact
--    polygon.
-- 3. An edge Mesh Block's weight is the share of its G-NAF addresses inside the polygon, where
--    data/gnaf/ holds addresses for it, else the share of its area inside (planar, in degrees: a
--    ratio within one Mesh Block).
-- 4. Census 2021 Mesh Block persons are on Ed3 Mesh Blocks. Each Ed3 Mesh Block is split over Ed4
--    Mesh Blocks by the ABS ratio (cg-mb), and each piece takes its Ed4 Mesh Block's weight.
-- 5. share = sum(persons × ratio × weight) / sum(persons × ratio) over the Ed3 Mesh Blocks of the SA1
--    (ABS Ed3 allocation file). shareLow counts inside Mesh Blocks only, shareHigh every Mesh Block
--    the polygon touches.
--
-- Mesh Block persons are perturbed by the ABS, so a share is good over many Mesh Blocks and rough
-- for one. Also writes out/mb-weights.parquet and out/sa1-shares.parquet.
LOAD spatial;
-- GeoJSON is WGS84 and the Mesh Blocks GDA2020 (EPSG:7844). The two differ by under 2 m, much less
-- than a Mesh Block, so the polygon is read as GDA2020 without a transformation.
CREATE TEMP TABLE area AS
SELECT ST_SetCRS(ST_Union_Agg(geom), 'EPSG:7844') AS g, first(name) AS name FROM ST_Read('data/area.geojson');
CREATE TEMP TABLE aid AS
SELECT 'https://example.org/asgs/study/area/' || md5(ST_AsHEXWKB(ST_Normalize(g))) AS area, name,
       ST_AsText(g) AS wkt
FROM area;

CREATE TEMP TABLE cand AS
SELECT m.code AS mb4, m.geometry AS g
FROM read_parquet('data/mb.parquet') m, area a
WHERE m.bbox.xmin <= ST_XMax(a.g) AND m.bbox.xmax >= ST_XMin(a.g)
  AND m.bbox.ymin <= ST_YMax(a.g) AND m.bbox.ymax >= ST_YMin(a.g);
-- A Mesh Block that shares only a boundary with the polygon, or whose area is inside or outside it but
-- for a sliver of under one thousandth (rounding along a shared boundary), is outside or inside. 99% of
-- Mesh Blocks hold 254 persons or fewer (2021), so a sliver moves a count by under 0.3 person there.
CREATE TEMP TABLE cls0 AS
SELECT c.mb4, c.g,
       CASE WHEN ST_Within(c.g, a.g) THEN 1.0 WHEN ST_Intersects(c.g, a.g)
         THEN ST_Area(ST_Intersection(c.g, a.g)) / nullif(ST_Area(c.g), 0) ELSE 0.0 END AS area_share
FROM cand c, area a;
CREATE TEMP TABLE cls AS
SELECT mb4, g, area_share,
       CASE WHEN area_share >= 0.999 THEN 'inside' WHEN area_share > 0.001 THEN 'edge' ELSE 'outside' END AS k
FROM cls0;
CREATE TEMP TABLE addr AS
SELECT ad.MB_2026_CODE AS mb4, count(*) AS n,
       count(*) FILTER (WHERE ST_Intersects(ST_SetCRS(ST_Point(ad.LONGITUDE, ad.LATITUDE), 'EPSG:7844'), a.g)) AS n_in
FROM read_parquet('data/gnaf/*.parquet', union_by_name = true) ad
JOIN (SELECT mb4 FROM cls WHERE k = 'edge') e ON e.mb4 = ad.MB_2026_CODE, area a
GROUP BY 1;
CREATE TEMP TABLE w AS
SELECT c.mb4, c.k,
       CASE c.k WHEN 'inside' THEN 1.0 WHEN 'outside' THEN 0.0
         ELSE coalesce(ad.n_in / ad.n, c.area_share) END AS w,
       CASE WHEN c.k = 'edge' AND ad.n > 0 THEN 'addresses' WHEN c.k = 'edge' THEN 'area' END AS basis,
       ad.n AS addresses, ad.n_in AS addresses_in
FROM cls c LEFT JOIN addr ad USING (mb4);
COPY (SELECT * FROM w ORDER BY mb4) TO 'out/mb-weights.parquet' (FORMAT parquet);

CREATE TEMP TABLE persons AS
SELECT split_part(region, '/mb/', 2) AS mb3, CAST(value AS DOUBLE) AS p
FROM read_parquet('data/mb-counts.parquet') WHERE measure LIKE '%/persons';
CREATE TEMP TABLE alloc AS
SELECT mb3, sa1 FROM read_parquet('data/mb-2021.parquet');
CREATE TEMP TABLE piece AS
SELECT g.MB_CODE_2021 AS mb3, g.MB_CODE_2026 AS mb4, CAST(g.RATIO_FROM_TO AS DOUBLE) AS r, p.p, al.sa1
FROM read_csv('data/cg-mb.csv', all_varchar = true, header = true) g
JOIN persons p ON p.mb3 = g.MB_CODE_2021
JOIN alloc al ON al.mb3 = g.MB_CODE_2021;
CREATE TEMP TABLE touched AS
SELECT DISTINCT pc.sa1 FROM piece pc JOIN w ON w.mb4 = pc.mb4 WHERE w.k <> 'outside';
CREATE TEMP TABLE shares AS
SELECT pc.sa1,
       sum(pc.p * pc.r) AS persons,
       sum(pc.p * pc.r * coalesce(w.w, 0)) AS inside,
       sum(pc.p * pc.r * CASE WHEN w.k = 'inside' THEN 1 ELSE 0 END) AS inside_low,
       sum(pc.p * pc.r * CASE WHEN w.k IN ('inside', 'edge') THEN 1 ELSE 0 END) AS inside_high
FROM piece pc JOIN touched USING (sa1) LEFT JOIN w ON w.mb4 = pc.mb4
GROUP BY pc.sa1
HAVING sum(pc.p * pc.r) > 0;
COPY (SELECT sa1, persons, inside, inside_low, inside_high, inside / persons AS share,
             inside_low / persons AS share_low, inside_high / persons AS share_high
      FROM shares ORDER BY sa1) TO 'out/sa1-shares.parquet' (FORMAT parquet);

-- The area's name and WKT go on the first row only, so they are written once.
SELECT aid.area,
       CASE WHEN row_number() OVER (ORDER BY s.sa1) = 1 THEN aid.name END AS name,
       CASE WHEN row_number() OVER (ORDER BY s.sa1) = 1 THEN aid.wkt END AS wkt,
       aid.area || '/geometry' AS geom,
       aid.area || '/sa1/' || s.sa1 AS row,
       'https://example.org/asgs/ed3/sa1/' || s.sa1 AS sa1,
       round(s.inside / s.persons, 6) AS share,
       round(s.inside_low / s.persons, 6) AS shareLow,
       round(s.inside_high / s.persons, 6) AS shareHigh,
       round(s.persons, 3) AS persons
FROM shares s CROSS JOIN aid
ORDER BY s.sa1
