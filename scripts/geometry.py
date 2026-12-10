"""Write the per-level geometry files of a release from the ABS GeoPackage
(dec-geom-files-per-level). For each level:

  out/geometry/<level>.parquet         GeoParquet, full resolution, code order
  out/geometry/<level>.geojsonl        GeoJSONSeq (RFC 8142), one feature per line
  out/geometry/<level>.geojsonl.idx    code,offset,length of each line
  out/client/<level>.json              the client copy: code, label, parent, bbox

Usage: python3 -I scripts/geometry.py <gpkg> <level>...
Run from the repository root. Needs the duckdb Python package.
"""
import json
import os
import sys

import duckdb

# level -> (layer prefix, code column, name column, parent code column)
LEVELS = {
    'aus': ('AUS', 'AUS_CODE_2026', 'AUS_NAME_2026', None),
    'ste': ('STE', 'STATE_CODE_2026', 'STATE_NAME_2026', 'AUS_CODE_2026'),
    'gccsa': ('GCCSA', 'GCCSA_CODE_2026', 'GCCSA_NAME_2026', 'STATE_CODE_2026'),
    'sa4': ('SA4', 'SA4_CODE_2026', 'SA4_NAME_2026', 'GCCSA_CODE_2026'),
    'sa3': ('SA3', 'SA3_CODE_2026', 'SA3_NAME_2026', 'SA4_CODE_2026'),
    'sa2': ('SA2', 'SA2_CODE_2026', 'SA2_NAME_2026', 'SA3_CODE_2026'),
    'sa1': ('SA1', 'SA1_CODE_2026', 'SA1_CODE_2026', 'SA2_CODE_2026'),
    'mb': ('MB', 'MB_CODE_2026', 'MB_CODE_2026', 'SA1_CODE_2026'),
}
# Row groups of about this many bytes, so a bbox read fetches little
# (research report, section 1: size row groups by bytes, not by rows).
ROW_GROUP_BYTES = 8 * 1024 * 1024


def main(gpkg, levels):
    os.makedirs('out/geometry', exist_ok=True)
    os.makedirs('out/client', exist_ok=True)
    db = duckdb.connect()
    db.execute('INSTALL spatial; LOAD spatial')
    db.execute("SET memory_limit = '4GB'")
    counts = {}
    for level in levels:
        prefix, code, name, parent = LEVELS[level]
        layer = f'{prefix}_2026_AUST_GDA2020'
        parent_sql = f'"{parent}"' if parent else 'NULL'
        # Regions without geometry (such as "Migratory - Offshore - Shipping")
        # have no shape to show or download; the count check uses this table.
        db.execute(f"""
            CREATE OR REPLACE TABLE g AS
            SELECT "{code}" AS code, "{name}" AS label, {parent_sql} AS parent, geom
            FROM ST_Read('{gpkg}', layer = '{layer}')
            WHERE geom IS NOT NULL
            ORDER BY code
        """)
        n = db.execute('SELECT count(*) FROM g').fetchone()[0]
        nulls = db.execute(f"""SELECT count(*) FROM ST_Read('{gpkg}', layer = '{layer}')
                               WHERE geom IS NULL""").fetchone()[0]
        counts[level] = {'features': n, 'withoutGeometry': nulls}

        db.execute(f"""
            COPY (
              SELECT code, label, parent,
                     {{'xmin': ST_XMin(geom), 'ymin': ST_YMin(geom),
                       'xmax': ST_XMax(geom), 'ymax': ST_YMax(geom)}} AS bbox,
                     geom
              FROM g ORDER BY code
            ) TO 'out/geometry/{level}.parquet'
            (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE_BYTES {ROW_GROUP_BYTES})
        """)

        # GeoJSONSeq and its offset index. Each line is one whole feature, so
        # any set of lines concatenates into a valid GeoJSONSeq file.
        cur = db.execute(f"""
            SELECT code, label, parent,
                   round(ST_XMin(geom), 6), round(ST_YMin(geom), 6),
                   round(ST_XMax(geom), 6), round(ST_YMax(geom), 6),
                   ST_AsGeoJSON(geom)
            FROM g ORDER BY code
        """)
        offset = 0
        client = []
        with open(f'out/geometry/{level}.geojsonl', 'wb') as out, \
             open(f'out/geometry/{level}.geojsonl.idx', 'w') as idx:
            idx.write('code,offset,length\n')
            while rows := cur.fetchmany(200):
                for c, label, par, x0, y0, x1, y1, geojson in rows:
                    feature = ('{"type":"Feature","id":' + json.dumps(c)
                               + ',"properties":' + json.dumps(
                                   {'code': c, 'label': label, 'level': level, 'parent': par},
                                   ensure_ascii=False, separators=(',', ':'))
                               + ',"geometry":' + geojson + '}\n').encode()
                    out.write(feature)
                    idx.write(f'{c},{offset},{len(feature)}\n')
                    offset += len(feature)
                    client.append([c, label, par, [x0, y0, x1, y1]])
        with open(f'out/client/{level}.json', 'w') as f:
            json.dump({'level': level, 'columns': ['code', 'label', 'parent', 'bbox'],
                       'rows': client}, f, ensure_ascii=False, separators=(',', ':'))
        print(f'{level}: {n} features, {nulls} without geometry, '
              f'{offset / 1e6:.1f} MB GeoJSONSeq', file=sys.stderr)
    with open('out/geometry/counts.json', 'w') as f:
        json.dump(counts, f, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
