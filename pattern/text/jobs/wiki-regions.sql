LOAD json;
WITH wd AS (
  SELECT DISTINCT replace(b.item.value, 'http://www.wikidata.org/entity/', '') AS qid,
         b.code.value AS code
  FROM (SELECT unnest(results.bindings) AS b
        FROM read_json('data/wikidata-asgs-articles.srj', maximum_object_size = 268435456))
),
art AS (SELECT DISTINCT qid FROM read_parquet('out/wiki/articles.parquet')),
coded AS (
  SELECT wd.qid, lower(left(code, 3)) AS kind, substr(code, 4) AS code2021
  FROM wd SEMI JOIN art USING (qid)
),
cg AS (
  SELECT 'sal' AS kind, SAL_CODE_2021 AS code2021, SAL_CODE_2026 AS code2026, CAST(RATIO_FROM_TO AS DOUBLE) AS ratio
  FROM read_csv('data/CG_SAL_2021_SAL_2026.csv', all_varchar = true, header = true)
  UNION ALL
  SELECT 'lga', LGA_CODE_2021, LGA_CODE_2026, CAST(RATIO_FROM_TO AS DOUBLE)
  FROM read_csv('data/CG_LGA_2021_LGA_2026.csv', all_varchar = true, header = true)
),
known AS (SELECT DISTINCT kind, code2021 FROM cg)
SELECT 'https://example.org/asgs/text/wikipedia/' || c.qid AS article,
       'https://example.org/asgs/ed3/' || c.kind || '/' || c.code2021 AS region2021,
       CASE WHEN c.kind = 'ucl' THEN 'https://example.org/asgs/def#UrbanCentreAndLocality' END AS uclClass,
       CASE WHEN c.kind = 'ucl' THEN c.code2021 END AS uclCode,
       CASE WHEN g.ratio >= 0.5 AND g.code2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/' || c.kind || '/' || g.code2026 END AS region,
       CASE WHEN c.kind <> 'ucl' AND k.code2021 IS NULL THEN 'true' END AS codeNotIn2021
FROM coded c
LEFT JOIN cg g ON g.kind = c.kind AND g.code2021 = c.code2021 AND g.ratio >= 0.5
LEFT JOIN known k ON k.kind = c.kind AND k.code2021 = c.code2021
ORDER BY c.qid, c.kind, c.code2021
