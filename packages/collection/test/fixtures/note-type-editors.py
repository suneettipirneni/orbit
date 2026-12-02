"""Create a live-format collection and record Anki's public field and layout values."""
import json
import sys
from pathlib import Path
from anki.collection import Collection
test = Path(__file__).resolve().parents[1]
sys.path.extend([str(test), str(test / "oracle")])
from editor_oracle import definition, layout

col = Collection(sys.argv[1])
try:
    basic = col.models.by_name("Basic")
    basic["flds"][0].update(font="Noto Sans", size=31, sticky=True, plainText=True,
                            excludeFromSearch=True, description="雪 · RTL", rtl=True, collapsed=True)
    basic["sortf"] = 1
    col.models.update_dict(basic)
    for name, fields in [("Cloze",["{{c2::Earth}} {{c5::Mars}}", ""]),
                         ("Basic (optional reversed card)",["Front","Back",""]),
                         ("Basic (optional reversed card)",["More","More back","yes"])]:
        n = col.new_note(col.models.by_name(name))
        n.fields = fields
        col.add_note(n, 1)
    col.add_image_occlusion_notetype()
    print(json.dumps([{"definition":definition(col,m["id"]), "layout":layout(col,m["id"])}
                      for m in col.models.all()]))
finally:
    col.close()
