"""Write the download files of the release: one GeoParquet 1.1 file per layer, <layer>.parquet,
with the full-resolution polygons of the source GeoPackage. Rows are in fid order, so row i
holds fid i (fids with geometry are 0..maxWithGeometry), and row groups of 1,000 rows let the
browser read only the groups that hold its hits (dec-pattern-downloads-by-fid). Snappy, which
every Parquet reader decodes. CRS EPSG:7844, as in the GeoPackage. A bbox covering column (GeoParquet 1.1) gives each row's extent.

Usage: python3 -I downloads.py <work dir> <release dir> <level> ...
"""
import json
import os
import sys

import pyarrow as pa
import pyarrow.parquet as pq
import shapely
from pyproj import CRS

ROW_GROUP = 1000


def main(work, rel, levels):
    for lv in levels:
        t = pq.read_table(os.path.join(work, 'out', 'sop-in', f'{lv}.parquet'))
        t = t.sort_by('fid')
        fids = t.column('fid').to_numpy()
        if (fids != range(len(fids))).any():
            sys.exit(f'downloads {lv}: fids are not 0..{len(fids) - 1}')
        b = shapely.bounds(shapely.from_wkb(t.column('geometry').to_numpy(zero_copy_only=False)))
        bbox = pa.StructArray.from_arrays([pa.array(b[:, i]) for i in range(4)], ['xmin', 'ymin', 'xmax', 'ymax'])
        t = t.append_column('bbox', bbox)
        geo = json.loads(t.schema.metadata[b'geo'])
        geo['version'] = '1.1.0'
        col = geo['columns'][geo['primary_column']]
        col['covering'] = {'bbox': {k: ['bbox', k] for k in ('xmin', 'ymin', 'xmax', 'ymax')}}
        # The source CRS, GDA2020 lon/lat (EPSG:7844), as PROJJSON; without it readers assume CRS84.
        col['crs'] = CRS.from_epsg(7844).to_json_dict()
        t = t.replace_schema_metadata({**t.schema.metadata, b'geo': json.dumps(geo).encode()})
        out = os.path.join(rel, f'{lv}.parquet')
        pq.write_table(t, out + '.tmp', row_group_size=ROW_GROUP, compression='snappy',
                       write_statistics=True)
        os.replace(out + '.tmp', out)
        print(f'downloads {lv}: {len(fids)} rows, {os.path.getsize(out) / 1e6:.1f} MB', file=sys.stderr)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
