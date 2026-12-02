import aqt
from anki.scheduler.v3 import CardAnswer
from qt_workflow import run, button, visible


def check_row(id_, kind):
    return f"""(()=>{{const row=document.getElementById('{kind}-{id_}')?.closest('tr');
    const checkbox=row?.querySelector('[role=checkbox]');if(!checkbox)return false;
    checkbox.click();return true}})()"""


def exercise(window, base):
    yield visible("Study queue")
    menu = next(action.menu() for action in window.menuBar().actions() if action.text().replace("&","")=="Workspace")
    delete = next(action for action in menu.actions() if action.text()=="Delete Selected Notes…")
    schedule = next(action for action in menu.actions() if action.text()=="Schedule Selected Cards…")
    assert not delete.isEnabled()
    col = aqt.mw.col
    deck = col.decks.add_normal_deck_with_name("Japanese").id
    model = col.models.by_name("Basic (and reversed card)")
    notes = []
    for word,back in (("星","Star"),("月","Moon"),("雲","Cloud"),("雨","Rain"),("海","Sea"),("風","Wind"),("空","Sky")):
        note = col.new_note(model)
        note.fields = [word,back]
        note.tags = ["japanese::nature"]
        col.add_note(note,deck)
        notes.append(note)
    checked = [note.card_ids()[0] for note in notes[:3]]
    all_cards = [card.id for note in notes for card in note.cards()]
    col._backend.grade_now(card_ids=[notes[0].card_ids()[1]],rating=CardAnswer.EASY)
    snapshot = col.db.all("select id,nid,type,due,ivl,reps from cards order by id")
    log = col.db.all("select * from revlog order by id")
    window.resize(1280,760)
    yield button("Card browser")
    for cid in checked:
        yield check_row(cid,"card")
    menu.aboutToShow.emit()
    yield lambda: delete.isEnabled() and schedule.isEnabled()
    delete.trigger()
    yield visible("Includes 3 sibling cards outside your selection.")
    yield visible("Deleting 3 notes will remove 6 cards from your collection.")
    window.grab().save(str(base/"delete-notes-wide.png"))
    yield button("Cancel")
    assert sorted(col.find_cards("")) == sorted(all_cards)
    yield button("Notes")
    yield visible("7 matching notes")
    for note in notes[:3]:
        yield check_row(note.id,"note")
    menu.aboutToShow.emit()
    yield lambda: delete.isEnabled() and not schedule.isEnabled()
    delete.trigger()
    yield visible("Deleting 3 notes will remove 6 cards from your collection.")
    window.resize(320,640)
    yield """(()=>{const box=document.querySelector('.detail-drawer .drawer-footer button:last-child')?.getBoundingClientRect();
    return box && box.x>=0 && box.right<=innerWidth && box.bottom<=innerHeight})()"""
    window.grab().save(str(base/"delete-notes-compact.png"))
    yield button("Delete 3 notes")
    yield visible("Deleted 3 notes and 6 cards.")
    menu.aboutToShow.emit()
    yield lambda: not delete.isEnabled()
    assert len(col.find_cards("")) == 8
    yield button("Undo")
    yield visible("Restored 3 notes and 6 cards.")
    yield visible("7 matching notes")
    assert col.db.all("select id,nid,type,due,ivl,reps from cards order by id") == snapshot
    assert col.db.all("select * from revlog order by id") == log
    print("Verified note deletion, sibling counts, cancellation and restored schedules in the native workspace.",flush=True)

run(exercise)
