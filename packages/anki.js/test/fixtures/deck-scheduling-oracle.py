"""Generate genuine package exports with preserved and reset scheduling as reference data."""
import json
import shutil
import sys
from pathlib import Path
from zipfile import ZipFile

from anki.collection import Collection, ExportAnkiPackageOptions

folder = Path(sys.argv[1])
orphaned = len(sys.argv) > 2 and sys.argv[2] == "orphaned"
col = Collection(str(folder / "current.anki2"))
parent = col.decks.id("Course")
child = col.decks.id("Course::Review")
filtered = col.decks.new_filtered("Daily filtered")
unrelated = col.decks.id("Unrelated")
custom = col.decks.add_config("Custom preset")
custom["fsrsWeights"] = [0.1] * 17
custom["fsrsParams5"] = [0.2] * 19
custom["fsrsParams6"] = [0.3] * 21
custom["rev"]["perDay"] = 137
col.decks.update_config(custom)
original = col.decks.get_config(1)
original["rev"]["perDay"] = 401
col.decks.update_config(original)
for did in (parent, child, 1):
    deck = col.decks.get(did)
    deck.update(conf=custom["id"] if did == child else 1,
                extendNew=13, extendRev=7, reviewLimit=51, newLimit=8,
                newLimitToday={"limit": 14, "today": 6},
                reviewLimitToday={"limit": 20, "today": 6},
                desiredRetention=92, desc="A study deck", md=True,
                browserCollapsed=True, collapsed=True, extraUserKey="personal",
                revToday=[6, 20], lrnToday=[6, 2], newToday=[6, 4], timeToday=[6, 40000])
    col.decks.update_dict(deck)
model = col.models.by_name("Basic")
cards = []
for label, did in [("New", parent), ("Review with position", child), ("Review without position", child),
                   ("Learning without position", child), ("Filtered new", child),
                   ("Filtered review", child), ("Default", 1)]:
    note = col.new_note(model)
    note.fields = [label, "answer"]
    note.tags = ["keep", "Marked", "LEECH", "Family::marked"]
    col.add_note(note, did)
    cards.append(note.card_ids()[0])
col.db.execute("update cards set flags=3, left=3004")
col.db.execute("update cards set due=40 where id=?", cards[0])
state = dict(pos=19, s=2.39467, d=4.1239, dr=0.891, decay=0.5015, lrt=1680190401, cd='{"queue":2}')
col.db.execute("update cards set type=2,queue=2,due=120,ivl=22,factor=2345,reps=9,lapses=2,data=? where id=?",
               json.dumps(state), cards[1])
del state["pos"]
col.db.execute("update cards set type=2,queue=-1,due=100,ivl=6,factor=2000,reps=8,data=? where id=?",
               json.dumps(state), cards[2])
col.db.execute("update cards set type=1,queue=1,due=1680001122,ivl=0,reps=2 where id=?", cards[3])
col.db.execute("update cards set did=?,odid=?,due=-1,odue=22,type=0,queue=2 where id=?",filtered,child,cards[4])
col.db.execute("update cards set did=?,odid=?,due=-2,odue=60,type=2,queue=2,reps=3 where id=?",filtered,child,cards[5])
if orphaned:
    # Old filtered exports can omit the origin deck. One such card converts every
    # filtered deck in the export and restores queues on all filtered cards.
    col.set_config("sched2021", False)
    col.db.execute("update cards set odid=789456 where id=?", cards[4])
    col.db.execute("update cards set type=3,queue=2,odue=1680001122 where id=?", cards[5])
    col.db.execute("update cards set did=?,odid=?,type=1,queue=-2,odue=79 where id=?",
                   filtered,child,cards[3])
for step, (cid, kind) in enumerate([(cards[1], 1), (cards[1], 4), (cards[2], 2)]):
    col.db.execute("insert into revlog values (?,?,?,?,?,?,?,?,?)", 1680190401000 + step, cid, -1,
                   0 if kind == 4 else 3, 22, 11, 2300, 1200, kind)
col.set_config("nextPos", 740)
col.set_config("creationOffset", -330)
col.db.execute("update col set crt=crt-?", 86400 * 180)
col.db.execute("pragma wal_checkpoint(truncate)")
shutil.copyfile(col.path, folder / "modern.sqlite")

def export(stem, legacy, scheduling, presets):
    archive = folder / "reference.apkg"
    col.export_anki_package(out_path=str(archive), limit=None, options=ExportAnkiPackageOptions(
        legacy=legacy, with_scheduling=scheduling, with_deck_configs=presets, with_media=False))
    with ZipFile(archive) as package:
        entry = "collection.anki21" if legacy else "collection.anki21b"
        (folder / stem).write_bytes(package.read(entry))
for legacy in (False, True):
    for scheduling in (False, True):
        for presets in (False, True):
            export(f"expected-{int(legacy)}-{int(scheduling)}-{int(presets)}", legacy, scheduling, presets)
col.close(downgrade=True)
shutil.copyfile(folder / "current.anki2", folder / "legacy.sqlite")
