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
    note.tags = ["language::French"]
    col.add_note(note, deck)
    col.media.write_data("pronunciation.mp3", b"media contents")
    card = note.card_ids()[0]
    for stamp, rating in [(1, 3), (2, 0)]:
        col.db.execute("insert into revlog values (?, ?, -1, ?, 4, 2, 2500, 4000, 1)", stamp, card, rating)
    child = col.decks.id("Vocabulary::French")
    config = col.decks.get(child)
    config.update(newLimit=12, reviewLimitToday={"limit": 37, "today": 2},
                  desiredRetention=92, md=True, desc="## Greetings")
    col.decks.update(config)
    col.decks.new_filtered("Practice")
    col.set_config("custom-meta", {"id": 9223372036854775663})
    preset = col.decks.get_config(1)
    preset["new"]["order"] = 0
    preset["rev"]["custom-color"] = "blue"
    preset["fsrsParams6"] = [0.4, 0.6]
    col.decks.update_config(preset)
    col.db.execute("insert into graves (oid,type,usn) values (?,?,?)", 123456, 1, -1)
    for name, legacy in [("modern", False), ("legacy", True)]:
        try:
            col.export_collection_package(str(base / (name + ".colpkg")),include_media=True,legacy=legacy)
        finally:
            col.reopen()
finally:
    col.close()
