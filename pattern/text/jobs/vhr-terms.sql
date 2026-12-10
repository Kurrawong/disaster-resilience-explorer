-- Victorian Heritage Register places (dec-places-vhr-from-api): one row per place and theme,
-- category (primary and secondary), architect or municipality, for facets. The API gives each as an
-- object keyed by id.
LOAD json;
CREATE OR REPLACE MACRO html_entities(s) AS replace(replace(replace(s, '&amp;', '&'), '&#39;', ''''), '&quot;', '"');
WITH d AS (SELECT json AS j FROM read_json_objects('data/vhd-vhr-details.jsonl', format = 'newline_delimited')),
p AS (SELECT 'https://example.org/asgs/places/vhr/' || (j->>'vhr_number') AS place, j FROM d),
theme1 AS (
  SELECT place, j->'primary_themes'->k AS v
  FROM p, unnest(json_keys(j->'primary_themes')) AS u(k) WHERE json_type(j, '$.primary_themes') = 'OBJECT'
),
cat1 AS (
  SELECT place, j->'primary_categories'->k AS v
  FROM p, unnest(json_keys(j->'primary_categories')) AS u(k) WHERE json_type(j, '$.primary_categories') = 'OBJECT'
),
rows AS (
  SELECT place, html_entities(v->>'name') AS theme, NULL AS category, NULL AS architect, NULL AS municipality FROM theme1
  UNION ALL
  SELECT place, html_entities(v->'secondary_themes'->k->>'name'), NULL, NULL, NULL
  FROM theme1, unnest(json_keys(v->'secondary_themes')) AS u(k) WHERE json_type(v, '$.secondary_themes') = 'OBJECT'
  UNION ALL
  SELECT place, NULL, html_entities(v->>'name'), NULL, NULL FROM cat1
  UNION ALL
  SELECT place, NULL, html_entities(v->'secondary_categories'->k->>'name'), NULL, NULL
  FROM cat1, unnest(json_keys(v->'secondary_categories')) AS u(k) WHERE json_type(v, '$.secondary_categories') = 'OBJECT'
  UNION ALL
  SELECT place, NULL, NULL, html_entities(j->'architects'->>k), NULL
  FROM p, unnest(json_keys(j->'architects')) AS u(k) WHERE json_type(j, '$.architects') = 'OBJECT'
  UNION ALL
  SELECT place, NULL, NULL, NULL, html_entities(j->'municipalities'->k->>'name')
  FROM p, unnest(json_keys(j->'municipalities')) AS u(k) WHERE json_type(j, '$.municipalities') = 'OBJECT'
)
SELECT DISTINCT * FROM rows
WHERE coalesce(theme, category, architect, municipality) <> ''
ORDER BY place, theme, category, architect, municipality
