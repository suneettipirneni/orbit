"""Populate a disposable local collection with repeatable study activity for the visual audit."""
import json
import sys
from pathlib import Path
from anki.collection import Collection

path = Path(sys.argv[1])
assert not path.exists()
col = Collection(str(path))
decks = [col.decks.add_normal_deck_with_name(n).id for n in ("Astronomy", "Astronomy::Stars", "Japanese")]
cards = []
for i in range(75):
    note = col.new_note(col.models.by_name("Basic"))
    note.fields = [f"Observation {i+1}", "Field note"]
    col.add_note(note, decks[i % len(decks)])
    card = note.cards()[0]
    card.queue = card.type = 2
    card.due, card.ivl = col.sched.today + (i*i + i//9) % 22, 1 + i % 52
    col.update_card(card)
    cards.append(card)
for age in range(45):
    for i in range(12 + (age*17+5) % 41):
        card = cards[(i+age)%len(cards)]
        rating = (1, 3, 4, 2, 3, 3, 3, 4, 3, 3)[(age+i) % 10]
        kind = 0 if i % 10 == 0 else 2 if i % 13 == 0 else 1
        timestamp = (col.sched.day_cutoff - (age + 1)*86400 + 60 + i)*1000
        col.db.execute("insert into revlog values (?, ?, -1, ?, ?, ?, 2500, ?, ?)",
                       timestamp, card.id, rating, card.ivl, card.ivl, 2500+73*i, kind)
if len(sys.argv) > 2:
    sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "packages/collection/test"))
    from study_statistics_oracle import study_statistics
    Path(sys.argv[2]).write_text(json.dumps([study_statistics(col, days, decks[0]) for days in (7, 30)]))
col.close()
