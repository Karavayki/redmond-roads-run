"""Shared projection and helpers for the bake. World frame: metres, x east, z south (three.js), origin at O."""
import math
BBOX = (-122.17, 47.62, -122.00, 47.73)          # lon/lat box fetched from Overture
LON0, LAT0 = -122.085, 47.675                    # world origin (middle of the box)
KX = 111320.0 * math.cos(math.radians(LAT0))
KY = 110574.0
Q = 0.25                                         # int16 quantum (m): +-8192 m covers the whole map

def to_xz(lon, lat):
    return (lon - LON0) * KX, -(lat - LAT0) * KY

def world_extent():
    x0, z1 = to_xz(BBOX[0], BBOX[1]); x1, z0 = to_xz(BBOX[2], BBOX[3])
    return x0, z0, x1, z1      # minx, minz, maxx, maxz
