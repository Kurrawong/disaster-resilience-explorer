-- AIDR disaster events (dec-places-aidr-csv): one row per event, with its point and the Mesh Block
-- that contains it, or the nearest state when no Mesh Block does (dec-places-point-in-mb).
-- Dates are M/D/YYYY H:MM, except those before 1900, which are DD/MM/YYYY HH:MM:SS. The description is HTML: tags become spaces and the entities in it are decoded.
LOAD spatial;
CREATE OR REPLACE MACRO html_text(s) AS trim(regexp_replace(
  replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(s, '<[^>]+>', ' ', 'g'),
    '&nbsp;', ' '), '&deg;', '°'), '&hellip;', '…'), '&quot;', '"'), '&#39;', ''''), '&rsquo;', '’'), '&lsquo;', '‘'),
    '&ldquo;', '“'), '&rdquo;', '”'), '&ndash;', '–'), '&mdash;', '—'), '&lt;', '<'), '&gt;', '>'), '&bull;', '•'), '&ordm;', 'º'), '&pound;', '£'), '&amp;', '&'),
  '\s+', ' ', 'g'));
CREATE OR REPLACE MACRO aidr_date(s) AS strftime(CASE WHEN length(split_part(s, ' ', 2)) = 8
  THEN strptime(split_part(s, ' ', 1), '%d/%m/%Y') ELSE strptime(split_part(s, ' ', 1), '%m/%d/%Y') END, '%Y-%m-%d');
WITH ev AS (
  SELECT CAST(id AS INTEGER) AS id, title, description, startDate, endDate,
         TRY_CAST(lat AS DOUBLE) AS lat, TRY_CAST(lon AS DOUBLE) AS lon, url
  FROM read_csv('data/aidr.csv', all_varchar = true, header = true)
),
mb AS (SELECT code, geometry, bbox FROM read_parquet('data/mb.parquet')),
inmb AS (
  SELECT ev.id, min(mb.code) AS mb
  FROM ev JOIN mb
    ON ev.lon BETWEEN mb.bbox.xmin AND mb.bbox.xmax AND ev.lat BETWEEN mb.bbox.ymin AND mb.bbox.ymax
   AND ST_Contains(mb.geometry, ST_Point(ev.lon, ev.lat))
  GROUP BY ev.id
),
ste AS (SELECT code, geometry FROM read_parquet('data/ste.parquet') WHERE geometry IS NOT NULL),
nearest AS (
  SELECT ev.id, arg_min(ste.code, ST_Distance(ste.geometry, ST_Point(ev.lon, ev.lat))) AS ste
  FROM ev ANTI JOIN inmb USING (id) CROSS JOIN ste
  WHERE ev.lat IS NOT NULL
  GROUP BY ev.id
)
SELECT 'https://example.org/asgs/places/aidr/' || ev.id AS event,
       ev.title AS title,
       html_text(ev.description) AS description,
       CASE WHEN ev.title LIKE '% - %' THEN split_part(ev.title, ' - ', 1) END AS eventType,
       aidr_date(ev.startDate) AS startDate,
       aidr_date(ev.endDate) AS endDate,
       ev.url AS url,
       CASE WHEN ev.lat IS NOT NULL THEN 'https://example.org/asgs/places/aidr/' || ev.id || '/point' END AS point,
       CASE WHEN ev.lat IS NOT NULL THEN 'POINT(' || ev.lon || ' ' || ev.lat || ')' END AS wkt,
       CASE WHEN inmb.mb IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || inmb.mb
            WHEN nearest.ste IS NOT NULL THEN 'https://example.org/asgs/ed4/ste/' || nearest.ste END AS region,
       CASE WHEN inmb.mb IS NULL AND nearest.ste IS NOT NULL THEN 'nearestState'
            WHEN inmb.mb IS NOT NULL THEN 'meshBlock' END AS linkedBy
FROM ev LEFT JOIN inmb USING (id) LEFT JOIN nearest USING (id)
ORDER BY ev.id
