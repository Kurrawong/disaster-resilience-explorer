-- Each alias address of out/gnaf.parquet as an alternative label of its principal, so a search for
-- the alias finds the principal (gnaf-core-plus-mb2026). Aliases have no node of their own in the KG.
WITH g AS (SELECT ADDRESS_DETAIL_PID, ADDRESS_LABEL, ALIAS_PRINCIPAL, PRINCIPAL_PID FROM read_parquet('out/gnaf.parquet'))
SELECT DISTINCT 'https://example.org/asgs/gnaf/address/' || a.PRINCIPAL_PID AS address, a.ADDRESS_LABEL AS altLabel
FROM g a JOIN g p ON p.ADDRESS_DETAIL_PID = a.PRINCIPAL_PID AND p.ALIAS_PRINCIPAL = 'P'
WHERE a.ALIAS_PRINCIPAL = 'A' AND a.ADDRESS_LABEL <> p.ADDRESS_LABEL
ORDER BY address, altLabel
