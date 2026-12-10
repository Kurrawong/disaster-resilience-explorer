LOAD excel;
SELECT 'https://example.org/asgs/ed4/lga/' || LGA_CODE_2026 AS region,
       'https://example.org/asgs/def#LocalGovernmentArea' AS class,
       LGA_CODE_2026 AS code,
       any_value(LGA_NAME_2026) AS name,
       count(*)::VARCHAR AS meshBlocks,
       round(sum(CAST(AREA_ALBERS_SQKM AS DOUBLE)), 4)::DECIMAL(18, 4)::VARCHAR AS area,
       'https://example.org/asgs/ed4/ste/' || any_value(STATE_CODE_2026) AS state
FROM read_xlsx('data/LGA_2026_AUST.xlsx', all_varchar = true)
WHERE LGA_CODE_2026 IS NOT NULL
GROUP BY LGA_CODE_2026
ORDER BY LGA_CODE_2026
