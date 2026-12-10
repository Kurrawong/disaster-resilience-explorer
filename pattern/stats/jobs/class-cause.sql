-- Cause of death groups counted by job mort: the LCOD sheet of the AIHW MORT SA3 workbook. The
-- description names the ICD-10 codes and chapter, as the sheet gives them. Only groups that Table 2
-- of either workbook ranks are written.
LOAD excel;
CREATE OR REPLACE MACRO codeset(s) AS array_to_string(list_sort(string_split(replace(s, ' ', ''), ',')), ',');
WITH rows AS (
  SELECT row_number() OVER () AS n, B AS chapter, C AS grp, D AS codes, F AS ref
  FROM read_xlsx('data/mort-sa3-2020-2024.xlsx', sheet = 'LCOD', header = false, all_varchar = true, range = 'A1:F400')
),
filled AS (
  SELECT *, last_value(chapter IGNORE NULLS) OVER (ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS chap
  FROM rows
),
used AS (
  SELECT DISTINCT codeset(regexp_extract(Y, '\(([^()]*)\)\s*$', 1)) AS codes FROM read_xlsx('data/mort-sa3-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000')
  UNION SELECT DISTINCT codeset(regexp_extract(Y, '\(([^()]*)\)\s*$', 1)) FROM read_xlsx('data/mort-lga-2020-2024.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:AD20000')
)
SELECT 'https://example.org/asgs/class/cause/' || ref AS item,
       'https://example.org/asgs/class/cause' AS scheme,
       ref AS code,
       grp AS title,
       'ICD-10 codes ' || codes || '. ICD-10 chapter: ' || chap || '.' AS description,
       NULL AS body,
       'https://www.aihw.gov.au/reports/life-expectancy-deaths/mort-books/contents/mort-books' AS source
FROM filled
WHERE ref LIKE 'LCOD%' AND codeset(codes) IN (SELECT codes FROM used)
ORDER BY ref
