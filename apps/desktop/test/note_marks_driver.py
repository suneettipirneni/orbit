import aqt
from threading import Event
from qt_workflow import button, run, visible


def reviewer_shows(expression):
    visible = []
    def poll():
        aqt.mw.web.page().runJavaScript(expression, visible.append)
        return any(visible)
    return poll


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    deck = col.decks.id("Astronomy")
    note = col.new_note(col.models.by_name("Basic (and reversed card)"))
    note.fields = ["Closest star to Earth?", "The Sun"]
    note.tags = ["stars"]
    col.add_note(note, deck)
    yield "window.dispatchEvent(new Event('orbit:refresh')); true"
    yield button("Astronomy")
    # Start from the workspace while the previous native deck list is still rendering.
    release = Event()
    try:
        aqt.mw.taskman.run_in_background(lambda: release.wait(5))
        aqt.mw.deckBrowser.refresh()
        yield button("Study deck")
    finally:
        release.set()
    reviewer = aqt.mw.reviewer
    yield lambda: aqt.mw.state == "review" and reviewer.state == "question" and reviewer.card
    yield reviewer_shows("!!document.querySelector('#qa')?.innerText.trim()")

    yield button("Card browser")
    yield button("Show marked cards")
    yield visible("No cards match this search.")
    reviewer.toggle_mark_on_current_note()
    yield reviewer_shows("document.querySelector('#_mark')?.hidden === false")
    yield visible("2 matching cards")
    yield button("Closest star to Earth?")
    yield "!!document.querySelector('[aria-label=\"Unmark note\"]')"
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&", "") == "Workspace")
    toggle = next(a for a in menu.actions() if a.text() == "Toggle Note Mark")
    menu.aboutToShow.emit()
    yield lambda: toggle.isEnabled()
    toggle.trigger()
    yield visible("No cards match this search.")
    assert col.get_note(note.id).tags == ["stars"]
    yield button("Undo")
    yield visible("2 matching cards")
    assert col.get_note(note.id).has_tag("marked")
    assert aqt.mw.state == "review" and reviewer.card.nid == note.id
    assert all((c.type, c.reps) == (0, 0) for c in note.cards())
    assert col.db.scalar("select count(*) from revlog") == 0
    aqt.mw.close()
    print("Verified reviewer marks update both browser siblings, workspace menu unmark and undo.", flush=True)


run(exercise)
