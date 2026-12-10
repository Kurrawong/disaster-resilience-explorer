-- Victorian Heritage Register places (dec-places-vhr-from-api): one row per place with its point
-- and the Mesh Block that contains it, or the nearest state when no Mesh Block does
-- (dec-places-point-in-mb). significance and historical_notes are HTML: tags become spaces and the
-- entities in them are decoded. registered_on is "Month D, YYYY".
LOAD spatial;
LOAD json;
CREATE OR REPLACE MACRO html_text(s) AS trim(regexp_replace(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(s, '<[^>]+>', ' ', 'g'),
    '&nbsp;', ' '), '&deg;', '°'), '&hellip;', '…'), '&quot;', '"'), '&#39;', ''''), '&rsquo;', '’'), '&lsquo;', '‘'),
    '&ldquo;', '“'), '&rdquo;', '”'), '&ndash;', '–'), '&mdash;', '—'), '&lt;', '<'), '&gt;', '>'), '&bull;', '•'), '&ordm;', 'º'), '&pound;', '£'), '&amp;', '&'),
  '\s+', ' ', 'g'));
WITH d AS (SELECT json AS j FROM read_json_objects('data/vhd-vhr-details.jsonl', format = 'newline_delimited')),
p AS (
  SELECT j->>'id' AS id, j->>'vhr_number' AS vhr, j->>'name' AS name, j->>'location' AS location,
         j->>'significance' AS significance, j->>'historical_notes' AS notes, j->>'status' AS status,
         j->>'registered_on' AS registered,
         TRY_CAST(j->>'latitude' AS DOUBLE) AS lat, TRY_CAST(j->>'longitude' AS DOUBLE) AS lon
  FROM d
),
mb AS (SELECT code, geometry, bbox FROM read_parquet('data/mb.parquet')),
inmb AS (
  SELECT p.id, min(mb.code) AS mb
  FROM p JOIN mb
    ON p.lon BETWEEN mb.bbox.xmin AND mb.bbox.xmax AND p.lat BETWEEN mb.bbox.ymin AND mb.bbox.ymax
   AND ST_Contains(mb.geometry, ST_Point(p.lon, p.lat))
  GROUP BY p.id
),
ste AS (SELECT code, geometry FROM read_parquet('data/ste.parquet') WHERE geometry IS NOT NULL),
nearest AS (
  SELECT p.id, arg_min(ste.code, ST_Distance(ste.geometry, ST_Point(p.lon, p.lat))) AS ste
  FROM p ANTI JOIN inmb USING (id) CROSS JOIN ste
  WHERE p.lat IS NOT NULL
  GROUP BY p.id
)
SELECT 'https://example.org/asgs/places/vhr/' || p.vhr AS place,
       p.name AS title,
       NULLIF(html_text(p.significance), '') AS description,
       NULLIF(html_text(p.notes), '') AS historicalNotes,
       p.vhr AS vhrNumber,
       NULLIF(p.location, '') AS address,
       NULLIF(p.status, '') AS status,
       strftime(TRY_STRPTIME(p.registered, '%B %d, %Y'), '%Y-%m-%d') AS registeredOn,
       'https://vhd.heritagecouncil.vic.gov.au/places/' || p.id AS url,
       'https://api.heritagecouncil.vic.gov.au/v1/places/' || p.id AS apiUrl,
       CASE WHEN p.lat IS NOT NULL THEN 'https://example.org/asgs/places/vhr/' || p.vhr || '/point' END AS point,
       CASE WHEN p.lat IS NOT NULL THEN 'POINT(' || p.lon || ' ' || p.lat || ')' END AS wkt,
       CASE WHEN inmb.mb IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || inmb.mb
            WHEN nearest.ste IS NOT NULL THEN 'https://example.org/asgs/ed4/ste/' || nearest.ste END AS region,
       CASE WHEN inmb.mb IS NOT NULL THEN 'meshBlock' WHEN nearest.ste IS NOT NULL THEN 'nearestState' END AS linkedBy
FROM p LEFT JOIN inmb USING (id) LEFT JOIN nearest USING (id)
ORDER BY p.vhr
