import sys, os, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq, pyarrow.compute as pc, time
REL="2026-12-16.0"; theme,typ,out=sys.argv[1:4]
os.makedirs(os.path.dirname(os.path.abspath(out)),exist_ok=True)   # before the download, so it is never lost at the last step
xmin,ymin,xmax,ymax=-122.17,47.62,-122.00,47.73
s3=fs.S3FileSystem(anonymous=True,region="us-west-2")
t0=time.time()
d=ds.dataset(f"overturemaps-us-west-2/release/{REL}/theme={theme}/type={typ}/",filesystem=s3,format="parquet")
f=(pc.field("bbox","xmin")<xmax)&(pc.field("bbox","xmax")>xmin)&(pc.field("bbox","ymin")<ymax)&(pc.field("bbox","ymax")>ymin)
t=d.to_table(filter=f)
pq.write_table(t,out)
print(typ,t.num_rows,round(time.time()-t0),"s")
