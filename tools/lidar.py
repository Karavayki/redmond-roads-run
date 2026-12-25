"""Terrain heights from the USGS 3DEP lidar survey (1 m bare-earth DEM, project WA_KingCounty_2021_B21, public domain).
Reads the tiles' 4 m overviews straight from the USGS bucket and resamples them onto the game's world grid."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.warp import transform
from geo import world_extent, LON0, LAT0, KX, KY

CELL = 8.0
BASE = "/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/WA_KingCounty_2021_B21/TIFF/"
TILES = ["x56y528", "x56y529", "x57y528", "x57y529"]
DEC = 4      # read the 1/4 overview (4 m pixels)
SOURCE = "USGS 3D Elevation Program (3DEP), 1 m lidar DEM, WA_KingCounty_2021_B21 (public domain)"

def mosaic(cache="/tmp/lidar_mosaic.npz"):
    if os.path.exists(cache):
        z = np.load(cache); return z["a"], tuple(z["t"])
    E0, N1 = 560000.0, 5290000.0; E1, N0 = 580000.0, 5270000.0
    res = float(DEC)
    W = int((E1 - E0) / res); Hh = int((N1 - N0) / res)
    A = np.full((Hh, W), np.nan, np.float32)
    for t in TILES:
        with rasterio.open(f"{BASE}USGS_1M_10_{t}_WA_KingCounty_2021_B21.tif") as r:
            w = r.width // DEC; h = r.height // DEC
            a = r.read(1, out_shape=(h, w), resampling=Resampling.average).astype(np.float32)
            nd = r.nodata
            if nd is not None: a[a == nd] = np.nan
            a[a < -100] = np.nan
            b = r.bounds; px = (b.right - b.left) / w
            c0 = int(round((b.left - E0) / res)); r0 = int(round((N1 - b.top) / res))
            c1 = min(W, c0 + w); r1 = min(Hh, r0 + h)
            sub = a[: r1 - max(r0, 0), : c1 - max(c0, 0)]
            tgt = A[max(r0, 0):r1, max(c0, 0):c1]
            m = np.isnan(tgt); tgt[m] = sub[m]
            print("tile", t, a.shape, np.nanmin(a), np.nanmax(a), file=sys.stderr)
    np.savez(cache, a=A, t=np.array([E0, N1, res]))
    return A, (E0, N1, res)

def build():
    A, (E0, N1, res) = mosaic()
    x0, z0, x1, z1 = world_extent()
    nx = int(np.ceil((x1 - x0) / CELL)) + 1; nz = int(np.ceil((z1 - z0) / CELL)) + 1
    gx = x0 + np.arange(nx) * CELL; gz = z0 + np.arange(nz) * CELL
    GX, GZ = np.meshgrid(gx, gz)
    lon = LON0 + GX / KX; lat = LAT0 - GZ / KY
    E, N = transform("EPSG:4326", "EPSG:26910", lon.ravel(), lat.ravel())
    E = np.array(E).reshape(GX.shape); N = np.array(N).reshape(GX.shape)
    fc = (E - E0) / res - 0.5; fr = (N1 - N) / res - 0.5
    c = np.clip(np.floor(fc).astype(int), 0, A.shape[1] - 2); r = np.clip(np.floor(fr).astype(int), 0, A.shape[0] - 2)
    u = np.clip(fc - c, 0, 1); v = np.clip(fr - r, 0, 1)
    G = A[r, c] * (1 - u) * (1 - v) + A[r, c + 1] * u * (1 - v) + A[r + 1, c] * (1 - u) * v + A[r + 1, c + 1] * u * v
    bad = np.isnan(G)
    if bad.any():
        print("lidar gaps", int(bad.sum()), file=sys.stderr)
        G[bad] = np.nanmedian(G)
    return G.astype(np.float32), (x0, z0, nx, nz)

if __name__ == "__main__":
    from PIL import Image
    G, meta = build()
    print(G.shape, G.min(), G.max())
    v = ((G - G.min()) / (G.max() - G.min()) * 255).astype(np.uint8)
    Image.fromarray(v).resize((640, int(640 * G.shape[0] / G.shape[1]))).save("/tmp/lidar.png")
