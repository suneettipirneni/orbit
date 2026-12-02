"""Seed a collection and record the installed Anki browser's duplicate groups."""
import json
import sys
from anki.collection import Collection
from anki.lang import set_lang

set_lang("en_US")

col = Collection(sys.argv[1])
try:
    basic = col.models.by_name("Basic")
    reverse = col.models.by_name("Basic (and reversed card)")
    reordered = col.models.copy(basic, add=False)
    reordered["name"] = "Observations"
    reordered["flds"][0]["name"] = "Label"
    reordered["flds"][1]["name"] = "front"
    reordered["tmpls"][0]["qfmt"] = "{{Label}}"
    reordered["tmpls"][0]["afmt"] = "{{front}}"
    reordered = col.models.get(col.models.add_dict(reordered).id)

    def add(model, values, tags=()):
        note = col.new_note(model)
        note.fields = values
        note.tags = list(tags)
        col.add_note(note, 1)
        return note

    add(basic, ["<b>Orbit</b>", "Bright &amp; clear"], ["astronomy","duplicate"])
    add(reverse, ['<img src="moon.png">', "Bright & clear"])
    add(basic, ['<img alt="sky" src="moon.png">', "<br>"])
    add(reordered, ["Survey", "Orbit"], ["astronomy"])
    add(reverse, ["Orbit", "<div></div>"])
    add(basic, ["orbit", "Different case"])
    add(basic, ["<img src='earth.png'>", "Other media"])
    cardless = add(basic, ["Orbit", "No cards"])
    col.db.execute("delete from cards where nid=?", cardless.id)
    fields = {f["name"] for model in col.models.all() for f in model["flds"]}
    limited = {query: {"ids":list(col.find_notes(query)), "groups":[{"value":v,"notes":ids} for v,ids in col.find_dupes("Front",query)]} for query in ["tag:astronomy","tag:absent"]}
    print(json.dumps({"limited":limited, "fields": sorted(fields, key=str.casefold), "groups": {
        field: [{"value": value, "notes": notes} for value, notes in col.find_dupes(field)]
        for field in ["Front", "front", "Back", "Text", "Label"]
    }}))
finally:
    col.close()
