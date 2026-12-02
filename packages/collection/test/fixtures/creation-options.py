"""Record add/copy choices while a reverse card is borrowed by a filtered deck."""
import json
import sys
from pathlib import Path
from anki.collection import Collection
from anki.scheduler_pb2 import CardAnswer

test = Path(__file__).resolve().parents[1]
sys.path.extend([str(test), str(test / "oracle")])
from creation_oracle import creation_options, copy_draft
from editor_fields import previous_notes, remember
from filtered_decks import build, options

col = Collection(sys.argv[1])
try:
    col.add_image_occlusion_notetype()
    model = col.models.by_name("Basic (and reversed card)")
    model["flds"][1].update(sticky=True, font="Noto Serif", size=24, description="星", rtl=True)
    col.models.update_dict(model)
    note = col.new_note(model)
    note.fields = ["🌕", '<b>星</b><img src="sky.jpg">[sound:star.mp3]']
    note.tags = ["天文::星", "𐀀", "\ue010"]
    col.add_note(note, col.decks.id("日本::空"))
    remember(col, note)
    card = note.cards()[1]
    col.set_deck([card.id], col.decks.id("語彙"))
    col._backend.grade_now(card_ids=[card.id], rating=CardAnswer.EASY)
    build(col, options(col, 0)["draft"] | {"name":"Practice", "terms":[dict(search=f"cid:{card.id}", limit=10, order=5)]})
    orphan = col.new_note(col.models.by_name("Basic"))
    orphan.fields = ["Orphan", ""]
    col.add_note(orphan, 1)
    col.db.execute("delete from cards where nid=?", orphan.id)
    targets = [None, {"noteId":note.id}, {"cardId":card.id}, {"noteId":orphan.id}]
    drafts = [copy_draft(col,t) if t else creation_options(col) for t in targets]
    print(json.dumps(dict(previous=previous_notes(col), targets=targets, drafts=drafts)))
finally:
    col.close()
