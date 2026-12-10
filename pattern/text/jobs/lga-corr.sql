SELECT 'https://example.org/asgs/ed3/lga/' || LGA_CODE_2021 AS "from",
       'https://example.org/asgs/def#LocalGovernmentArea' AS class,
       LGA_NAME_2021 AS fromName,
       LGA_CODE_2021 AS fromCode,
       CASE WHEN CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND LGA_CODE_2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/lga/' || LGA_CODE_2026 END AS mapsTo,
       'https://example.org/asgs/ed3/lga/' || LGA_CODE_2021 || '/correspondence/' || coalesce(LGA_CODE_2026, 'none') AS "row",
       CASE WHEN LGA_CODE_2026 IS NOT NULL THEN 'https://example.org/asgs/ed4/lga/' || LGA_CODE_2026 END AS "to",
       CAST(RATIO_FROM_TO AS DOUBLE)::DECIMAL(12, 9)::VARCHAR AS ratio,
       INDIV_TO_REGION_QLTY_INDICATOR AS individualQuality,
       OVERALL_QUALITY_INDICATOR AS overallQuality,
       BMOS_NULL_FLAG AS bmosNull,
       'https://example.org/asgs/ed4/source/CG_LGA_2021_LGA_2026.csv' AS source
FROM read_csv('data/CG_LGA_2021_LGA_2026.csv', all_varchar = true, header = true)
WHERE LGA_CODE_2021 IS NOT NULL
ORDER BY LGA_CODE_2021, LGA_CODE_2026
