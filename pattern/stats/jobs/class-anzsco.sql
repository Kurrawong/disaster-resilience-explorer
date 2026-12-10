-- ANZSCO 2021 major groups, counted by gcp-occupation, described by OSCA 2024 v1.0
-- (stats-classification-items-as-documents). Title and description are the OSCA major group's
-- title and lead statement (OSCA Category Descriptions, Table 2). The body is every OSCA occupation
-- (Table 1: title, alternative titles, lead statement, main tasks, specialisations) whose ANZSCO
-- 2021 Australian Update code (correspondence Table 4) is in that major group, one paragraph each.
-- An OSCA occupation that corresponds to codes in two major groups is in both.
LOAD excel;
WITH major AS (
  SELECT A AS code, B AS title, C AS lead
  FROM read_xlsx('data/osca-descriptions.xlsx', sheet = 'Table 2', header = false, all_varchar = true, range = 'A6:E700')
  WHERE regexp_full_match(A, '[1-8]')
),
occ AS (
  SELECT A AS osca, B AS title, C AS alt, D AS lead, I AS tasks, J AS spec
  FROM read_xlsx('data/osca-descriptions.xlsx', sheet = 'Table 1', header = false, all_varchar = true, range = 'A6:K2000')
  WHERE regexp_full_match(A, '[0-9]{6}')
),
corr AS (
  SELECT DISTINCT A AS osca, substr(C, 1, 1) AS major
  FROM read_xlsx('data/osca-correspondence.xlsx', sheet = 'Table 4', header = false, all_varchar = true, range = 'A6:E2000')
  WHERE regexp_full_match(A, '[0-9]{6}') AND regexp_full_match(C, '[0-9]{6}')
),
body AS (
  SELECT corr.major,
         string_agg(concat_ws('. ', occ.title, NULLIF('Also called ' || occ.alt, 'Also called '), occ.lead,
                              NULLIF('Tasks: ' || occ.tasks, 'Tasks: '), NULLIF('Specialisations: ' || occ.spec, 'Specialisations: ')),
                    chr(10) || chr(10) ORDER BY occ.osca) AS text
  FROM corr JOIN occ USING (osca)
  GROUP BY corr.major
)
SELECT 'https://example.org/asgs/class/anzsco/' || major.code AS item,
       'https://example.org/asgs/class/anzsco' AS scheme,
       major.code AS code,
       major.title,
       major.lead AS description,
       body.text AS body,
       'https://www.abs.gov.au/statistics/classifications/osca-occupation-standard-classification-australia/2024-version-1-0/data-downloads' AS source
FROM major LEFT JOIN body ON body.major = major.code
ORDER BY major.code
