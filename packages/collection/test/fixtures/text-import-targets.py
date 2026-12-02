"""Record Anki's public API results and committed databases for the Node reader."""
import json
import shutil
import sys
from pathlib import Path

from anki.collection import Collection

folder = Path(sys.argv[1])
path = folder / "source.anki2"
collection = Collection(str(path))
cases = {}


def capture(name):
    defaults = collection.defaults_for_adding(current_review_card=None)
    duplicates = collection.get_config("csvDuplicateResolution", 0)
    scope = collection.get_config("matchScope", 0)
    models = collection.models.all_names_and_ids()
    cases[name] = {
        "fieldTypes": {
            "selected": defaults.notetype_id,
            "models": [{"id": m.id, "name": m.name} for m in models],
        },
        "textImport": {
            "decks": [{"id": d.id, "name": d.name} for d in collection.decks.all_names_and_ids()],
            "types": [{"id": t.id, "name": t.name, "fields": list(collection._backend.get_field_names(t.id))}
                      for t in sorted(models, key=lambda t: t.name.casefold())],
            "defaultDeckId": defaults.deck_id,
            "defaultTypeId": defaults.notetype_id,
            "duplicates": duplicates if type(duplicates) is int and 0 <= duplicates <= 2 else 0,
            "scope": scope if type(scope) is int and 0 <= scope <= 1 else 0,
        },
    }
    collection.db.execute("pragma wal_checkpoint(truncate)")
    shutil.copyfile(path, folder / (name + ".anki2"))


try:
    basic = collection.models.by_name("Basic")
    cloze = collection.models.by_name("Cloze")
    deck = collection.decks.id("Straße::語彙")
    alternate = collection.decks.id("Æther")
    filtered = collection.decks.new_filtered("Filtered")
    first = collection.models.copy(basic)
    first["name"] = "Aardvark"
    collection.models.update_dict(first)
    for name in ("雪", "ßaa", "SSb", "áster"):
        model = collection.models.copy(basic)
        model["name"] = name
        collection.models.update_dict(model)
    collection.set_config("curModel", basic["id"])
    collection.set_config("curDeck", deck)
    capture("initial")
    collection.set_config("_deck_%s_lastNotetype" % deck, cloze["id"])
    collection.set_config("csvDuplicateResolution", 2)
    collection.set_config("matchScope", 1)
    capture("remember-note-type")
    collection.set_config("addToCur", False)
    collection.set_config("_nt_%s_lastDeck" % basic["id"], alternate)
    capture("remember-deck")
    collection.set_config("_nt_%s_lastDeck" % basic["id"], filtered)
    capture("filtered-remembered-deck")
    collection.set_config("curDeck", filtered)
    collection.set_config("csvDuplicateResolution", True)
    collection.set_config("matchScope", "1")
    capture("filtered-current-deck")
    collection.set_config("curModel", -80)
    collection.set_config("curDeck", -90)
    collection.set_config("addToCur", "false")
    collection.set_config("csvDuplicateResolution", 1.0)
    capture("missing-and-malformed")
finally:
    collection.close()
print(json.dumps(cases))
