"""Capture the pickers from a populated collection using Anki's public APIs."""
import json
import sys
from anki.collection import Collection

col = Collection(sys.argv[1])
try:
    root = col.decks.id("Science")
    nested = col.decks.id("Science::星")
    col.decks.id("Science Lab")
    col.decks.new_filtered("Practice")
    basic = col.models.by_name("Basic")
    model = col.models.copy(basic, add=False)
    model["name"] = "星 Notes"
    model["tmpls"][0]["name"] = "Recall *"
    mid = col.models.add_dict(model).id
    note = col.new_note(col.models.get(mid))
    note.fields = ["Star prompt", "Parallax"]
    note.tags = ["Straße::Sterne::青", "Alpha::Leaf", "Άλφα::κόσμος", "ΐ::x", "𐐀::x", "𞤀::z"]
    col.add_note(note, nested)
    control = col.new_note(basic)
    control.fields[0] = "Control prompt"
    col.add_note(control, 1)
    unused = col.new_note(basic)
    unused.fields[0] = "Removed"
    unused.tags = ["Unused::Registry"]
    col.add_note(unused, root)
    col.remove_notes([unused.id])
    paths = {}
    for tag in col.tags.all():
        parent = ""
        for part in tag.split("::"):
            parent = parent + "::" + part if parent else part
            paths.setdefault(parent.casefold(), parent)
    print(json.dumps({
        "deck": [d.name for d in col.decks.all_names_and_ids()],
        "tag": sorted(paths.values(), key=str.casefold),
        "note": [m.name for m in col.models.all_names_and_ids()],
        "card": sorted({t["name"] for m in col.models.all() for t in m["tmpls"]}, key=str.casefold),
        "noteId": note.id,
    }))
finally:
    col.close()
