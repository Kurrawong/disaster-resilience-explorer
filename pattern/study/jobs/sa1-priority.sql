-- Facts for the priority SA1 rules (package dr-srl-priority-clusters, decision dr-priority-sa1-rule):
-- for each ASGS Edition 3 (2021) SA1, the share of its persons aged 75 and over (G04), of persons who
-- need assistance with core activities (G18) and of persons who speak English not well or not at all
-- (G13); for each state, the 90th percentile of each share over its SA1s; and SA1 adjacency.
--
-- The rules in pattern/study/rules/priority.srl compare each share with its state's percentile; this
-- job only measures. Shares come from the Census 2021 SA1 counts that pattern/stats writes
-- (data/long/), each over the SA1's G04 total persons. The percentile is over the SA1s of the state
-- with at least one person.
--
-- Adjacency: two Ed3 SA1s are adjacent when they share at least two boundary vertices, which is a
-- shared edge; a single shared vertex is a corner and does not count. Ed3 SA1 polygons are not in the
-- release, so each Ed4 Mesh Block stands for the Ed3 SA1 that the largest piece of its persons'
-- Ed3 Mesh Blocks belongs to (ABS correspondence ratio, then the Ed3 allocation file). The ABS draws
-- Mesh Blocks with shared vertices, so matching vertices rounded to 1e-7 degrees (about 1 cm) finds
-- shared edges; the polygon join it replaces took hours.
LOAD spatial;
CREATE TEMP TABLE obs AS
SELECT split_part(region, '/sa1/', 2) AS sa1, dataset, item, CAST(value AS DOUBLE) AS v
FROM read_parquet(['data/long/gcp-age.parquet', 'data/long/gcp-assistance.parquet'], union_by_name = true)
WHERE region LIKE '%/ed3/sa1/%';
CREATE TEMP TABLE tot AS
SELECT split_part(region, '/sa1/', 2) AS sa1, dataset, CAST(value AS DOUBLE) AS v
FROM read_parquet('data/long/gcp-totals.parquet')
WHERE region LIKE '%/ed3/sa1/%'
  AND dataset IN ('https://example.org/asgs/stat/dataset/census2021-age', 'https://example.org/asgs/stat/dataset/census2021-language-english');
CREATE TEMP TABLE f AS
SELECT p.sa1, left(p.sa1, 1) AS ste, p.v AS persons,
       coalesce(a.v, 0) / p.v AS share75,
       coalesce(s.v, 0) / p.v AS shareAssist,
       coalesce(e.v, 0) / p.v AS shareEnglish
FROM (SELECT sa1, v FROM tot WHERE dataset LIKE '%/census2021-age') p
LEFT JOIN (SELECT sa1, sum(v) AS v FROM obs WHERE dataset LIKE '%/census2021-age'
             AND item IN ('https://example.org/asgs/class/age/075_079', 'https://example.org/asgs/class/age/080_084',
                          'https://example.org/asgs/class/age/085_089', 'https://example.org/asgs/class/age/090_094',
                          'https://example.org/asgs/class/age/095_099', 'https://example.org/asgs/class/age/100_ov')
           GROUP BY 1) a USING (sa1)
LEFT JOIN (SELECT sa1, v FROM obs WHERE dataset LIKE '%/census2021-assistance' AND item = 'https://example.org/asgs/class/assistance/all') s USING (sa1)
LEFT JOIN (SELECT sa1, v FROM tot WHERE dataset LIKE '%/census2021-language-english') e USING (sa1)
WHERE p.v > 0;
CREATE TEMP TABLE thr AS
SELECT ste, quantile_cont(share75, 0.9) AS p75, quantile_cont(shareAssist, 0.9) AS pAssist,
       quantile_cont(shareEnglish, 0.9) AS pEnglish, count(*) AS n
FROM f GROUP BY ste;

CREATE TEMP TABLE m4 AS
SELECT g.MB_CODE_2026 AS mb4, arg_max(a.sa1, CAST(g.RATIO_FROM_TO AS DOUBLE)) AS sa1
FROM read_csv('data/cg-mb.csv', all_varchar = true, header = true) g
JOIN read_parquet('data/mb-2021.parquet') a ON a.mb3 = g.MB_CODE_2021
GROUP BY 1;
CREATE TEMP TABLE vx AS
SELECT DISTINCT sa1, round(ST_X(p.geom), 7) AS x, round(ST_Y(p.geom), 7) AS y
FROM (SELECT m4.sa1, unnest(ST_Dump(ST_Points(m.geometry))) AS p
      FROM read_parquet('data/mb.parquet') m JOIN m4 ON m4.mb4 = m.code);
CREATE TEMP TABLE shared AS
SELECT x, y, unnest(list(sa1)) AS sa1 FROM vx GROUP BY x, y HAVING count(*) > 1;
CREATE TEMP TABLE adj AS
SELECT p.sa1 AS a, q.sa1 AS b FROM shared p JOIN shared q USING (x, y)
WHERE p.sa1 <> q.sa1 GROUP BY ALL HAVING count(*) >= 2;
COPY (SELECT * FROM f ORDER BY sa1) TO 'out/sa1-priority-facts.parquet' (FORMAT parquet);
COPY (SELECT * FROM adj ORDER BY a, b) TO 'out/sa1-adjacency.parquet' (FORMAT parquet);

-- One row per SA1 fact, per state percentile and per adjacency (both directions).
SELECT 'https://example.org/asgs/ed3/sa1/' || sa1 AS sa1, 'https://example.org/asgs/ed3/ste/' || ste AS ste,
       round(persons, 0) AS persons, round(share75, 6) AS share75, round(shareAssist, 6) AS shareAssist,
       round(shareEnglish, 6) AS shareEnglish,
       NULL AS p75, NULL AS pAssist, NULL AS pEnglish, NULL AS adjacent
FROM f
UNION ALL
SELECT NULL, 'https://example.org/asgs/ed3/ste/' || ste, NULL, NULL, NULL, NULL,
       round(p75, 6), round(pAssist, 6), round(pEnglish, 6), NULL
FROM thr
UNION ALL
SELECT 'https://example.org/asgs/ed3/sa1/' || a, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
       'https://example.org/asgs/ed3/sa1/' || b
FROM adj
