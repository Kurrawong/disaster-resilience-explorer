"""rHEALPix helpers shared by cells.py and cover.py: the DGGS (rhealpixdggs WGS84_003,
WGS84 ellipsoid, N_side 3), cell boundary polygons in lon/lat, and the cells of a resolution
that intersect a geometry."""
import shapely
from rhealpixdggs.cell import Cell
from rhealpixdggs.dggs import WGS84_003 as DGGS


def cell_from_id(cell_id):
    return Cell(DGGS, (cell_id[0], *(int(d) for d in cell_id[1:])))


def cell_polygon(cell_id):
    """The cell's boundary as a lon/lat polygon, counter-clockwise.

    In the equatorial faces a cell is bounded by two meridians and two parallels, so its four
    corners describe it exactly in lon/lat. Polar cells have curved edges; nine points per
    edge follow them.
    """
    cell = cell_from_id(cell_id)
    n = 2 if cell.ellipsoidal_shape == 'quad' else 9
    ring = [(float(x), float(y)) for x, y in cell.boundary(n=n, plane=False)]
    return shapely.orient_polygons(shapely.Polygon(ring)) if hasattr(shapely, 'orient_polygons') \
        else shapely.geometry.polygon.orient(shapely.Polygon(ring), 1.0)


def cells_intersecting(geom, resolution, faces=('R', 'S'), start=2, min_lat=-60.0):
    """Cell ids at `resolution` whose polygon intersects `geom` (lon/lat), by descent from
    the cells at resolution `start` of the given faces. Cells reaching south of `min_lat`
    (near the pole, where lon/lat polygons degenerate) are left out; ASGS ends at -43.74."""
    shapely.prepare(geom)
    frontier = []
    for face in faces:
        frontier.extend(_descendants(face, start))
    for res in range(start, resolution + 1):
        keep = []
        for cid in frontier:
            poly = cell_polygon(cid)
            if poly.bounds[1] < min_lat or not poly.is_valid:
                continue
            if geom.intersects(poly):
                keep.append(cid)
        if res == resolution:
            return keep
        frontier = [c + str(d) for c in keep for d in range(9)]
    return []


def _descendants(prefix, resolution):
    ids = [prefix]
    for _ in range(resolution):
        ids = [i + str(d) for i in ids for d in range(9)]
    return ids
