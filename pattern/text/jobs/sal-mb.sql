LOAD excel;
SELECT 'https://example.org/asgs/ed4/mb/' || MB_CODE_2026 AS mb,
       'https://example.org/asgs/ed4/sal/' || SAL_CODE_2026 AS region
FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true)
WHERE MB_CODE_2026 IS NOT NULL AND SAL_CODE_2026 IS NOT NULL
ORDER BY MB_CODE_2026
