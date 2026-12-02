"""Make full collection exports in both supported encodings using the pinned engine."""
from pathlib import Path
import sys

from anki.collection import Collection

base = Path(sys.argv[1])
col = Collection(str(base / "source.anki2"))
try:
    deck = col.decks.id("Vocabulary")
    note = col.new_note(col.models.by_name("Basic (and reversed card)"))
    note.fields = ["Moon", "Lune"]
    col.add_note(note, deck)
    col.media.write_data("pronunciation.mp3", b"media contents")
    card = note.card_ids()[0]
    for stamp, rating in [(1, 3), (2, 0)]:
        col.db.execute("insert into revlog values (?, ?, -1, ?, 4, 2, 2500, 4000, 1)", stamp, card, rating)
    for name, legacy in [("modern", False), ("legacy", True)]:
        try:
            col.export_collection_package(str(base / (name + ".colpkg")),include_media=True,legacy=legacy)
        finally:
            col.reopen()
finally:
    col.close()
