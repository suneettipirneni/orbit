import sys
from pathlib import Path
from anki.collection import Collection, DeckIdLimit, ExportAnkiPackageOptions

folder = Path(sys.argv[1])
col = Collection(str(folder / "source.anki2"))
try:
    for file, deck, question, answer in [
        ("First deck", "Finder astronomy", "Which planet has rings?", "Saturn"),
        ("Second deck", "Finder geometry", "How many sides does a triangle have?", "Three"),
    ]:
        did = col.decks.add_normal_deck_with_name(deck).id
        note = col.new_note(col.models.by_name("Basic"))
        note.fields = [question, answer]
        col.add_note(note, did)
        col.export_anki_package(out_path=str(folder / (file + ".apkg")),
                                limit=DeckIdLimit(did), options=ExportAnkiPackageOptions())
    did = col.decks.add_normal_deck_with_name("Cleanup examples").id
    for fields in (["Orientation", ""], ["", "Surviving answer"]):
        note = col.new_note(col.models.by_name("Basic (and reversed card)" if fields[0] else "Basic"))
        note.fields = ["Front", "Back"]
        col.add_note(note, did)
        note.fields = fields
        col.update_note(note)
    col.export_anki_package(out_path=str(folder / "Cleanup examples.apkg"), limit=DeckIdLimit(did),
                            options=ExportAnkiPackageOptions())
finally:
    col.close()
