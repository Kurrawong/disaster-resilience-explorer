LOAD excel;
WITH mb AS (
  SELECT MB_CODE_2026 AS mb, SA1_CODE_2026 AS sa1, SA2_CODE_2026 AS sa2, SA3_CODE_2026 AS sa3,
         SA4_CODE_2026 AS sa4, CAST(AREA_ALBERS_SQKM AS DOUBLE) AS area
  FROM read_xlsx('data/MB_2026_AUST.xlsx', all_varchar = true)
  WHERE MB_CODE_2026 IS NOT NULL
),
unit AS (
  SELECT MB_CODE_2026 AS mb, SAL_CODE_2026 AS code
  FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true)
  WHERE MB_CODE_2026 IS NOT NULL AND SAL_CODE_2026 IS NOT NULL
),
joined AS (SELECT unit.code, mb.* FROM unit JOIN mb USING (mb)),
total AS (SELECT code, sum(area) AS area FROM joined GROUP BY code),
pairs AS (
  SELECT code, level, other, count(*) AS n, sum(area) AS area
  FROM joined,
       LATERAL (VALUES ('sa1', sa1), ('sa2', sa2), ('sa3', sa3), ('sa4', sa4)) AS l(level, other)
  GROUP BY code, level, other
)
SELECT 'https://example.org/asgs/ed4/sal/' || p.code AS region,
       'https://example.org/asgs/ed4/' || p.level || '/' || p.other AS other,
       'https://example.org/asgs/ed4/sal/' || p.code || '/overlap/' || p.level || '/' || p.other AS overlap,
       p.n::VARCHAR AS meshBlocks,
       round(p.area, 4)::DECIMAL(18, 4)::VARCHAR AS area,
       CASE WHEN t.area > 0 THEN round(p.area / t.area, 6)::DECIMAL(9, 6)::VARCHAR END AS fraction
FROM pairs p JOIN total t USING (code)
ORDER BY p.code, p.level, p.other
