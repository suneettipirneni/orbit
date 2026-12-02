"""Capture rows and ordering from pinned Anki's stock Notes browser."""
from contextlib import closing
import json
import sys
import time
from anki.collection import Collection
from anki.config import Config

columns = {"noteFld": "noteFld", "noteType": "note", "template": "template", "tags": "noteTags",
           "noteCrt": "noteCrt", "noteMod": "noteMod", "cardMod": "cardMod",
           "reviews": "cardReps", "lapses": "cardLapses", "question": "question", "answer": "answer",
           "deck": "deck", "due": "cardDue", "cardEase": "cardEase", "intervalDays": "cardIvl",
           "originalPosition": "originalPosition", "difficulty": "difficulty", "stability": "stability",
           "retrievability": "retrievability"}
with closing(Collection(sys.argv[1])) as col:
    archive = col.decks.id("Archive::Old")
    filtered = col.decks.new_filtered("Preview")
    now = int(time.time())
    today = col.sched.today
    for name in ("Basic", "Basic (and reversed card)"):
        nt = col.models.by_name(name)
        nt["tmpls"][0].update(bqfmt="Prompt {{Front}} [sound:bell.mp3]",
                              bafmt="{{FrontSide}}<hr>{{Back}} {{tts en_US:Front}}")
        col.models.update_dict(nt)
    examples = []
    for i in range(52):
        model = col.models.by_name("Basic" if i % 2 else "Basic (and reversed card)")
        note = col.new_note(model)
        note.fields = [f"Specimen {51-i:02}", f"<b>Reverse {i}</b>"]
        note.tags = [f"group-{i % 3}"]
        col.add_note(note, 1)
        col.db.execute("update notes set mod=? where id=?", 1700000000 - i*1000, note.id)
        for ord, card in enumerate(note.cards()):
            col.db.execute("update cards set reps=?, lapses=?, mod=? where id=?",
                           3*i + ord, i%3 + ord, 1701000000+i*1000+ord*500, card.id)
            if i % 4:
                mem = json.dumps(dict(pos=41+i, d=6.3, s=0.2, lrt=now-86400)) if i%3 else "{}"
                col.db.execute("update cards set type=2,queue=2,factor=?,ivl=?,due=?,data=? where id=?",
                               2311+ord*703, 3+i+ord, today-i-ord, mem, card.id)
            if i==1:
                col.db.execute("update cards set odid=did,did=?,odue=due,due=-100000 where id=?", filtered,card.id)
            if i==2 and ord:
                col.db.execute("update cards set did=? where id=?",archive,card.id)
            if i==3:
                col.db.execute("update cards set queue=-1 where id=?",card.id)
            if i==5:
                col.db.execute("update cards set type=1,queue=1,due=? where id=?",now+86400*11,card.id)
            if i==6 and ord:
                col.db.execute("update cards set queue=-2 where id=?",card.id)
            if i<7 and ord==len(note.card_ids())-1:
                examples.append(card.id)
    col.set_config_bool(Config.Bool.BROWSER_TABLE_SHOW_NOTES_MODE, True)
    col._backend.set_active_browser_columns(list(columns.values()))
    cells = {nid:dict(zip(columns,(cell.text for cell in col._backend.browser_row_for_id(nid).cells)))
             for nid in col.find_notes("cid:" + ",".join(map(str,examples)))}
    orders = {key: {direction: list(col.find_notes("", order=col.get_browser_column(native),
                                                   reverse=(direction == "desc"))) for direction in ("asc", "desc")}
              for key, native in columns.items() if col.get_browser_column(native).sorting_notes}
    print(json.dumps(dict(cells=cells, orders=orders, cards=examples)))
