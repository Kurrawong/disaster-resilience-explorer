LOAD excel;
SELECT 'https://example.org/asgs/ed4/sal/' || SAL_CODE_2026 AS region,
       'https://example.org/asgs/def#SuburbAndLocality' AS class,
       SAL_CODE_2026 AS code,
       any_value(SAL_NAME_2026) AS name,
       count(*)::VARCHAR AS meshBlocks,
       round(sum(CAST(AREA_ALBERS_SQKM AS DOUBLE)), 4)::DECIMAL(18, 4)::VARCHAR AS area,
       'https://example.org/asgs/ed4/ste/' || any_value(STATE_CODE_2026) AS state
FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true)
WHERE SAL_CODE_2026 IS NOT NULL
GROUP BY SAL_CODE_2026
ORDER BY SAL_CODE_2026
