-- G-NAF Core columns, derived from the full G-NAF release (gnaf-core-columns-from-full-release), plus
-- the Edition 4 Mesh Block code (gnaf-core-plus-mb2026). One row per address that is not retired
-- (CONFIDENCE > -1, as the G-NAF ADDRESS_VIEW). Side outputs: out/gnaf.parquet (every Core row, the
-- full record, fid order, row groups of 10,000) and out/sop-in/gnaf.parquet (principal points for the
-- SOP writer). The rows this job returns are the KG stub of each principal address (gnaf-thin-stub-in-kg).
-- fid order is the Mesh Block's fid in ed4-pattern-1, then the PID (gnaf-fids-in-mesh-block-order).
LOAD spatial;
CREATE OR REPLACE MACRO psv(f) AS TABLE
  SELECT * FROM read_csv(f, delim = '|', header = true, all_varchar = true, quote = '', escape = '');
CREATE OR REPLACE MACRO num(p, n, s) AS nullif(concat(p, n, s), '');
CREATE TEMP TABLE core AS
WITH ad AS (SELECT * FROM psv('data/gnaf/*_ADDRESS_DETAIL_psv.psv') WHERE CAST(CONFIDENCE AS INTEGER) > -1),
sl AS (SELECT * FROM psv('data/gnaf/*_STREET_LOCALITY_psv.psv')),
loc AS (SELECT * EXCLUDE (filename) FROM read_csv('data/gnaf/*_LOCALITY_psv.psv', delim = '|', header = true, all_varchar = true,
                                                       quote = '', escape = '', filename = true)
        WHERE filename NOT LIKE '%STREET_LOCALITY%'),
st AS (SELECT * FROM psv('data/gnaf/*_STATE_psv.psv')),
geo AS (SELECT * FROM psv('data/gnaf/*_ADDRESS_DEFAULT_GEOCODE_psv.psv') WHERE DATE_RETIRED IS NULL),
m21 AS (SELECT a.ADDRESS_DETAIL_PID, m.MB_2021_CODE FROM psv('data/gnaf/*_ADDRESS_MESH_BLOCK_2021_psv.psv') a
        JOIN psv('data/gnaf/*_MB_2021_psv.psv') m USING (MB_2021_PID) WHERE a.DATE_RETIRED IS NULL),
m26 AS (SELECT a.ADDRESS_DETAIL_PID, m.MB_CODE_2026, a.MB_MATCH_CODE FROM psv('data/gnaf/*_ADDRESS_MESH_BLOCK_2026_psv.psv') a
        JOIN psv('data/gnaf/*_MB_2026_psv.psv') m USING (MB_PID_2026) WHERE a.DATE_RETIRED IS NULL),
alias AS (SELECT ALIAS_PID, min(PRINCIPAL_PID) AS PRINCIPAL_PID FROM psv('data/gnaf/*_ADDRESS_ALIAS_psv.psv')
          WHERE DATE_RETIRED IS NULL GROUP BY ALIAS_PID),
ps AS (SELECT SECONDARY_PID, min(PRIMARY_PID) AS PRIMARY_PID FROM psv('data/gnaf/*_PRIMARY_SECONDARY_psv.psv')
       WHERE DATE_RETIRED IS NULL GROUP BY SECONDARY_PID),
site AS (SELECT ADDRESS_SITE_PID, ADDRESS_SITE_NAME FROM psv('data/gnaf/*_ADDRESS_SITE_psv.psv')),
flat AS (SELECT * FROM psv('data/gnaf/Authority_Code_FLAT_TYPE_AUT_psv.psv')),
lvl AS (SELECT * FROM psv('data/gnaf/Authority_Code_LEVEL_TYPE_AUT_psv.psv')),
sfx AS (SELECT * FROM psv('data/gnaf/Authority_Code_STREET_SUFFIX_AUT_psv.psv')),
gt AS (SELECT * FROM psv('data/gnaf/Authority_Code_GEOCODE_TYPE_AUT_psv.psv')),
mbfid AS (SELECT fid AS mb_fid, code FROM read_parquet('data/mb-fids.parquet')),
c AS (
  SELECT ad.ADDRESS_DETAIL_PID, ad.DATE_CREATED, ad.ADDRESS_SITE_PID,
         site.ADDRESS_SITE_NAME, ad.BUILDING_NAME, flat.NAME AS FLAT_TYPE, num(ad.FLAT_NUMBER_PREFIX, ad.FLAT_NUMBER, ad.FLAT_NUMBER_SUFFIX) AS FLAT_NUMBER,
         lvl.NAME AS LEVEL_TYPE, num(ad.LEVEL_NUMBER_PREFIX, ad.LEVEL_NUMBER, ad.LEVEL_NUMBER_SUFFIX) AS LEVEL_NUMBER,
         num(ad.NUMBER_FIRST_PREFIX, ad.NUMBER_FIRST, ad.NUMBER_FIRST_SUFFIX) AS NUMBER_FIRST,
         num(ad.NUMBER_LAST_PREFIX, ad.NUMBER_LAST, ad.NUMBER_LAST_SUFFIX) AS NUMBER_LAST,
         num(ad.LOT_NUMBER_PREFIX, ad.LOT_NUMBER, ad.LOT_NUMBER_SUFFIX) AS LOT_NUMBER,
         sl.STREET_NAME, sl.STREET_TYPE_CODE AS STREET_TYPE, sfx.NAME AS STREET_SUFFIX,
         loc.LOCALITY_NAME, st.STATE_ABBREVIATION AS STATE, ad.POSTCODE, ad.LEGAL_PARCEL_ID,
         m21.MB_2021_CODE AS MB_CODE, m26.MB_CODE_2026 AS MB_2026_CODE, CAST(m26.MB_MATCH_CODE AS TINYINT) AS MB_MATCH_CODE,
         ad.ALIAS_PRINCIPAL, alias.PRINCIPAL_PID, ad.PRIMARY_SECONDARY, ps.PRIMARY_PID,
         gt.NAME AS GEOCODE_TYPE, CAST(geo.LONGITUDE AS DOUBLE) AS LONGITUDE, CAST(geo.LATITUDE AS DOUBLE) AS LATITUDE,
         CAST(ad.CONFIDENCE AS TINYINT) AS CONFIDENCE, mbfid.mb_fid
  FROM ad
  JOIN sl USING (STREET_LOCALITY_PID)
  JOIN loc ON loc.LOCALITY_PID = ad.LOCALITY_PID
  JOIN st ON st.STATE_PID = loc.STATE_PID
  LEFT JOIN geo USING (ADDRESS_DETAIL_PID)
  LEFT JOIN m21 USING (ADDRESS_DETAIL_PID)
  LEFT JOIN m26 USING (ADDRESS_DETAIL_PID)
  LEFT JOIN alias ON alias.ALIAS_PID = ad.ADDRESS_DETAIL_PID
  LEFT JOIN ps ON ps.SECONDARY_PID = ad.ADDRESS_DETAIL_PID
  LEFT JOIN site USING (ADDRESS_SITE_PID)
  LEFT JOIN flat ON flat.CODE = ad.FLAT_TYPE_CODE
  LEFT JOIN lvl ON lvl.CODE = ad.LEVEL_TYPE_CODE
  LEFT JOIN sfx ON sfx.CODE = sl.STREET_SUFFIX_CODE
  LEFT JOIN gt ON gt.CODE = geo.GEOCODE_TYPE_CODE
  LEFT JOIN mbfid ON mbfid.code = m26.MB_CODE_2026
)
SELECT CAST(row_number() OVER (ORDER BY mb_fid NULLS LAST, ADDRESS_DETAIL_PID) - 1 AS INTEGER) AS fid,
       ADDRESS_DETAIL_PID, DATE_CREATED,
       concat_ws(', ',
         BUILDING_NAME,
         nullif(concat_ws(' ', FLAT_TYPE, FLAT_NUMBER), ''),
         nullif(concat_ws(' ', LEVEL_TYPE, LEVEL_NUMBER), ''),
         concat_ws(' ',
           CASE WHEN NUMBER_FIRST IS NULL AND LOT_NUMBER IS NOT NULL THEN 'LOT ' || LOT_NUMBER
                ELSE concat_ws('-', NUMBER_FIRST, NUMBER_LAST) END,
           STREET_NAME, STREET_TYPE, STREET_SUFFIX),
         concat_ws(' ', LOCALITY_NAME, STATE, POSTCODE)) AS ADDRESS_LABEL,
       ADDRESS_SITE_NAME, BUILDING_NAME, FLAT_TYPE, FLAT_NUMBER, LEVEL_TYPE, LEVEL_NUMBER,
       NUMBER_FIRST, NUMBER_LAST, LOT_NUMBER, STREET_NAME, STREET_TYPE, STREET_SUFFIX,
       LOCALITY_NAME, STATE, POSTCODE, LEGAL_PARCEL_ID, MB_CODE, ALIAS_PRINCIPAL, PRINCIPAL_PID,
       PRIMARY_SECONDARY, PRIMARY_PID, GEOCODE_TYPE, LONGITUDE, LATITUDE,
       MB_2026_CODE, MB_MATCH_CODE, CONFIDENCE
FROM c;
COPY (SELECT * FROM core ORDER BY fid) TO 'out/gnaf.parquet' (FORMAT parquet, COMPRESSION snappy, ROW_GROUP_SIZE 10000);
COPY (SELECT fid, ADDRESS_DETAIL_PID AS pid, ADDRESS_LABEL AS label, MB_2026_CODE AS mb, ST_Point(LONGITUDE, LATITUDE) AS geometry
      FROM core WHERE ALIAS_PRINCIPAL = 'P' AND LONGITUDE IS NOT NULL ORDER BY fid)
  TO 'out/sop-in/gnaf.parquet' (FORMAT parquet);
SELECT 'https://example.org/asgs/gnaf/address/' || ADDRESS_DETAIL_PID AS address,
       ADDRESS_LABEL AS label,
       CAST(fid AS VARCHAR) AS fid,
       CASE WHEN MB_2026_CODE IS NOT NULL THEN 'https://example.org/asgs/ed4/mb/' || MB_2026_CODE END AS mb,
       CASE WHEN LATITUDE IS NOT NULL THEN 'https://example.org/asgs/gnaf/address/' || ADDRESS_DETAIL_PID || '/point' END AS point,
       CASE WHEN LATITUDE IS NOT NULL THEN '<http://www.opengis.net/def/crs/EPSG/0/7844> POINT(' || LATITUDE || ' ' || LONGITUDE || ')' END AS wkt
FROM core
WHERE ALIAS_PRINCIPAL = 'P'
ORDER BY fid
