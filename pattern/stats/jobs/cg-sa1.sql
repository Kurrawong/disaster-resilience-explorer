-- ABS correspondence SA1 2021 (ASGS Ed3) to SA1 2026 (Ed4), decision crosswalk-main-structure:
-- every row an asgs:Correspondence, asgs:mapsTo where RATIO_FROM_TO is 0.5 or more
-- (dec-text-correspondence-half). The file has no names, so the label is the code.
SELECT 'https://example.org/asgs/ed3/sa1/' || SA1_CODE_2021 AS "from",
       'https://example.org/asgs/def#StatisticalArea1' AS class,
       SA1_CODE_2021 AS fromName,
       SA1_CODE_2021 AS fromCode,
       CASE WHEN CAST(RATIO_FROM_TO AS DOUBLE) >= 0.5 AND SA1_CODE_2026 IS NOT NULL
            THEN 'https://example.org/asgs/ed4/sa1/' || SA1_CODE_2026 END AS mapsTo,
       'https://example.org/asgs/ed3/sa1/' || SA1_CODE_2021 || '/correspondence/' || coalesce(SA1_CODE_2026, 'none') AS "row",
       CASE WHEN SA1_CODE_2026 IS NOT NULL THEN 'https://example.org/asgs/ed4/sa1/' || SA1_CODE_2026 END AS "to",
       CAST(RATIO_FROM_TO AS DOUBLE)::DECIMAL(12, 9)::VARCHAR AS ratio,
       INDIV_TO_REGION_QLTY_INDICATOR AS individualQuality,
       OVERALL_QUALITY_INDICATOR AS overallQuality,
       BMOS_NULL_FLAG AS bmosNull,
       'https://example.org/asgs/ed4/source/CG_SA1_2021_SA1_2026.csv' AS source
FROM read_csv('data/CG_SA1_2021_SA1_2026.csv', all_varchar = true, header = true)
WHERE SA1_CODE_2021 IS NOT NULL
ORDER BY SA1_CODE_2021, SA1_CODE_2026
