-- AIDR disaster events (dec-places-aidr-csv): one row per event and non-empty impact column, such
-- as Deaths or Insured Cost (Australian dollars of the event's year, as the source gives them).
WITH ev AS (SELECT * FROM read_csv('data/aidr.csv', all_varchar = true, header = true)),
long AS (
  UNPIVOT ev ON COLUMNS(* EXCLUDE (id, resourceType, title, description, startDate, endDate, lat, lon,
    documentType, author, regions, subjects, url, resourceUrl))
  INTO NAME measure VALUE amount
)
SELECT 'https://example.org/asgs/places/aidr/' || id AS event,
       'https://example.org/asgs/places/aidr/' || id || '/impact/' || regexp_replace(lower(measure), '[^a-z]+', '-', 'g') AS impact,
       measure,
       amount
FROM long
WHERE TRY_CAST(amount AS DOUBLE) IS NOT NULL
ORDER BY CAST(id AS INTEGER), measure
