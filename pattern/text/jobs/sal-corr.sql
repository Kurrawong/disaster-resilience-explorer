SELECT 'https://example.org/asgs/ed3/sal/' || SAL_CODE_2021 AS "from",
       'https://example.org/asgs/def#SuburbAndLocality' AS class,
       SAL_NAME_2021 AS fromName,
       SAL_CODE_2021 AS fromCode,
       CASE WHEN CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND SAL_CODE_2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/sal/' || SAL_CODE_2026 END AS mapsTo,
       'https://example.org/asgs/ed3/sal/' || SAL_CODE_2021 || '/correspondence/' || coalesce(SAL_CODE_2026, 'none') AS "row",
       CASE WHEN SAL_CODE_2026 IS NOT NULL THEN 'https://example.org/asgs/ed4/sal/' || SAL_CODE_2026 END AS "to",
       CAST(RATIO_FROM_TO AS DOUBLE)::DECIMAL(12, 9)::VARCHAR AS ratio,
       INDIV_TO_REGION_QLTY_INDICATOR AS individualQuality,
       OVERALL_QUALITY_INDICATOR AS overallQuality,
       BMOS_NULL_FLAG AS bmosNull,
       'https://example.org/asgs/ed4/source/CG_SAL_2021_SAL_2026.csv' AS source
FROM read_csv('data/CG_SAL_2021_SAL_2026.csv', all_varchar = true, header = true)
WHERE SAL_CODE_2021 IS NOT NULL
ORDER BY SAL_CODE_2021, SAL_CODE_2026
