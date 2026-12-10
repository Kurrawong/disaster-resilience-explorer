-- Queensland Heritage Register places (qhr-link-by-suburb-name), from the XML export as JSON Lines.
-- The significance is the criteria statements joined; description and history are kept as
-- physical description and historical notes. HTML tags become spaces and entities are decoded.
-- Each place links to the Ed4 Queensland SAL whose name matches its suburb (case, and a
-- " (Qld)" suffix, ignored); else to the Ed4 LGA whose name matches its LGA field without the
-- council words; else to Queensland. One row per alternate name.
LOAD json;
LOAD excel;
CREATE OR REPLACE MACRO html_text(s) AS trim(regexp_replace(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(s, '<[^>]+>', ' ', 'g'),
    '&nbsp;', ' '), '&deg;', '°'), '&hellip;', '…'), '&quot;', '"'), '&#39;', ''''), '&rsquo;', '’'), '&lsquo;', '‘'),
    '&ldquo;', '“'), '&rdquo;', '”'), '&ndash;', '–'), '&mdash;', '—'), '&lt;', '<'), '&gt;', '>'), '&bull;', '•'), '&ordm;', 'º'), '&pound;', '£'), '&amp;', '&'),
  '\s+', ' ', 'g'));
CREATE OR REPLACE MACRO norm(s) AS trim(regexp_replace(upper(s), '\s*\((QLD|QUEENSLAND)\)\s*$', ''));
CREATE OR REPLACE MACRO council(s) AS trim(regexp_replace(upper(s),
  '\s+(ABORIGINAL SHIRE COUNCIL|REGIONAL COUNCIL|CITY COUNCIL|SHIRE COUNCIL|TOWN COUNCIL|ISLAND COUNCIL|COUNCIL)$', ''));
WITH p AS (
  SELECT place_ref AS ref, name, description, history, criterion, alternate_name, street_address, suburb, lga,
         register_entry_date AS entered
  FROM read_json('data/qhr.jsonl', format = 'newline_delimited',
                 columns = {place_ref: 'VARCHAR', name: 'VARCHAR', description: 'VARCHAR', history: 'VARCHAR',
                            criterion: 'VARCHAR[]', alternate_name: 'VARCHAR[]', street_address: 'VARCHAR',
                            suburb: 'VARCHAR', lga: 'VARCHAR', register_entry_date: 'VARCHAR'})
),
sal AS (
  SELECT DISTINCT SAL_CODE_2026 AS code, norm(SAL_NAME_2026) AS n
  FROM read_xlsx('data/SAL_2026_AUST.xlsx', all_varchar = true) WHERE STATE_CODE_2026 = '3'
),
lga AS (
  SELECT DISTINCT LGA_CODE_2026 AS code, council(regexp_replace(LGA_NAME_2026, '\s*\(.*\)$', '')) AS n
  FROM read_xlsx('data/LGA_2026_AUST.xlsx', all_varchar = true) WHERE STATE_CODE_2026 = '3'
),
link AS (
  SELECT p.ref,
         CASE WHEN count(DISTINCT sal.code) = 1 THEN 'https://example.org/asgs/ed4/sal/' || min(sal.code)
              WHEN count(DISTINCT lga.code) = 1 THEN 'https://example.org/asgs/ed4/lga/' || min(lga.code)
              ELSE 'https://example.org/asgs/ed4/ste/3' END AS region,
         CASE WHEN count(DISTINCT sal.code) = 1 THEN 'suburbName'
              WHEN count(DISTINCT lga.code) = 1 THEN 'councilName' ELSE 'state' END AS linkedBy
  FROM p LEFT JOIN sal ON sal.n = norm(p.suburb) LEFT JOIN lga ON lga.n = council(p.lga)
  GROUP BY p.ref
)
SELECT 'https://example.org/asgs/places/qhr/' || p.ref AS place,
       p.name AS title,
       alt.a AS alternative,
       p.ref,
       NULLIF(html_text(array_to_string(p.criterion, ' ')), '') AS significance,
       NULLIF(html_text(p.description), '') AS physical,
       NULLIF(html_text(p.history), '') AS history,
       NULLIF(concat_ws(', ', NULLIF(p.street_address, ''), NULLIF(p.suburb, '')), '') AS address,
       NULLIF(p.suburb, '') AS suburb,
       NULLIF(p.lga, '') AS lga,
       strftime(TRY_STRPTIME(p.entered, '%Y-%m-%d %H:%M:%S'), '%Y-%m-%d') AS registeredOn,
       'https://www.data.qld.gov.au/dataset/the-queensland-heritage-register' AS url,
       'https://data.des.qld.gov.au/__data/assets/xml_file/0024/404970/heritage-register-2025.xml' AS source,
       'https://creativecommons.org/licenses/by/4.0/' AS license,
       link.region,
       link.linkedBy
FROM p JOIN link USING (ref)
LEFT JOIN (SELECT ref, unnest(alternate_name) AS a FROM p) AS alt USING (ref)
ORDER BY p.ref, alt.a
