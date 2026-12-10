-- Addresses per Edition 4 Mesh Block, so "how many addresses" needs no walk over address triples
-- (gnaf-thin-stub-in-kg). addresses counts every Core row in the Mesh Block, aliases included;
-- principals counts principal addresses only.
SELECT 'https://example.org/asgs/ed4/mb/' || MB_2026_CODE AS mb,
       CAST(count(*) AS VARCHAR) AS addresses,
       CAST(count(*) FILTER (WHERE ALIAS_PRINCIPAL = 'P') AS VARCHAR) AS principals
FROM read_parquet('out/gnaf.parquet')
WHERE MB_2026_CODE IS NOT NULL
GROUP BY MB_2026_CODE
ORDER BY mb
