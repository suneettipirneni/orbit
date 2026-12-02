"""Record filenames and sync entries produced by the installed Anki writer."""
import json, sys, sqlite3
from pathlib import Path
from anki.collection import Collection
base=Path(sys.argv[1])
col=Collection(str(base/"ref.anki2"))
try:
    (Path(col.media.dir())/"Diagram.SVG").write_bytes(b"existing")
    names=[col.media.write_data(name, value.encode()) for name,value in json.load(sys.stdin)]
    with sqlite3.connect(str(col.media.dir())+".db2") as db:
        rows=db.execute("select fname,csum,dirty from media order by fname").fetchall()
    print(json.dumps([names,rows]))
finally:
    col.close()
