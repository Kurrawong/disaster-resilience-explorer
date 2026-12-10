LOAD json;
WITH a AS (
  SELECT qid, sections FROM read_parquet('out/wiki/articles.parquet')
  QUALIFY row_number() OVER (PARTITION BY qid ORDER BY date_modified DESC, revision DESC) = 1
),
s AS (
  SELECT qid, unnest(json_extract(sections, '$[*]')) AS part,
         generate_subscripts(json_extract(sections, '$[*]'), 1) AS ord
  FROM a
)
SELECT 'https://example.org/asgs/text/wikipedia/' || qid AS article,
       'https://example.org/asgs/text/wikipedia/' || qid || '/section/' || ord AS section,
       ord::VARCHAR AS "order",
       nullif(trim(json_extract_string(part, '$.name')), '') AS heading,
       array_to_string(json_extract_string(part, '$..value'), chr(10) || chr(10)) AS "text"
FROM s
WHERE json_extract_string(part, '$.type') = 'section'
  AND length(array_to_string(json_extract_string(part, '$..value'), '')) > 0
ORDER BY qid, ord
