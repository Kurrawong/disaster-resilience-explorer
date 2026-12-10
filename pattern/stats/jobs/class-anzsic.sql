-- ANZSIC 2006 divisions, counted by gcp-industry and cabee: title and definition from the ABS
-- division-definitions page (scripts/anzsic.py keeps the paragraphs as published).
LOAD json;
SELECT 'https://example.org/asgs/class/anzsic/' || division AS item,
       'https://example.org/asgs/class/anzsic' AS scheme,
       division AS code,
       title,
       definition AS description,
       NULL AS body,
       'https://www.abs.gov.au/statistics/classifications/australian-and-new-zealand-standard-industrial-classification-anzsic/2006-revision-2-0/division-definitions' AS source
FROM read_json('data/anzsic-divisions.jsonl', format = 'newline_delimited')
ORDER BY division
