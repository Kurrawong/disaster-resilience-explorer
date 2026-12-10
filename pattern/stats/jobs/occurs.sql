-- stat:occursIn from each classification item to each Ed4 SA1, SA2, SA3 or LGA that a non-zero
-- observation of it maps to (stats-classification-items-as-documents). Reads the long rows the
-- statistics jobs wrote to out/long/, and maps Ed3 to Ed4 where RATIO_FROM_TO is 0.5 or more, as
-- asgs:mapsTo does (dec-text-correspondence-half).
WITH long AS (
  SELECT DISTINCT region, item FROM read_parquet('out/long/*.parquet')
  WHERE item IS NOT NULL AND TRY_CAST(value AS DOUBLE) <> 0
),
cg AS (
  SELECT 'https://example.org/asgs/ed3/sa1/' || SA1_CODE_2021 AS ed3, 'https://example.org/asgs/ed4/sa1/' || SA1_CODE_2026 AS ed4, RATIO_FROM_TO AS r
  FROM read_csv('data/CG_SA1_2021_SA1_2026.csv', all_varchar = true, header = true)
  UNION ALL
  SELECT 'https://example.org/asgs/ed3/sa2/' || SA2_CODE_2021, 'https://example.org/asgs/ed4/sa2/' || SA2_CODE_2026 AS ed4, RATIO_FROM_TO AS r
  FROM read_csv('data/CG_SA2_2021_SA2_2026.csv', all_varchar = true, header = true)
  UNION ALL
  SELECT 'https://example.org/asgs/ed3/sa3/' || SA3_CODE_2021, 'https://example.org/asgs/ed4/sa3/' || SA3_CODE_2026, RATIO_FROM_TO
  FROM read_csv('data/CG_SA3_2021_SA3_2026.csv', all_varchar = true, header = true)
  UNION ALL
  SELECT 'https://example.org/asgs/ed3/lga/' || LGA_CODE_2021, 'https://example.org/asgs/ed4/lga/' || LGA_CODE_2026, RATIO_FROM_TO
  FROM read_csv('data/CG_LGA_2021_LGA_2026.csv', all_varchar = true, header = true)
)
SELECT DISTINCT long.item, cg.ed4 AS region
FROM long JOIN cg ON cg.ed3 = long.region
WHERE CAST(cg.r AS DOUBLE) >= 0.5 AND cg.ed4 IS NOT NULL
ORDER BY 1, 2
