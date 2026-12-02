import aqt
from qt_workflow import run, visible, button, input_value


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    home = col.decks.id("Astronomy")
    child = col.decks.id("Astronomy::Stars")
    for name in ("Astronomy::Orbits", "Biology::Botany", "Japanese"):
        col.decks.id(name)
    for name, did, tags in [("Saturn", home, ["planets", "astronomy"]), ("Venus",home,["planets"]),
                            ("Vega",child,["stars"]), ("Sirius",child,["stars"])]:
        n = col.new_note(col.models.by_name("Basic"))
        n.fields = [name, "Example"]
        n.tags = tags
        col.add_note(n,did)
    yield "window.dispatchEvent(new Event('orbit:refresh'));true"
    window.resize(1280,780)
    yield f"document.getElementById('deck-{home}')?.click() || !!document.getElementById('deck-{home}')"
    menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","")=="Workspace")
    action = next(a for a in menu.actions() if a.text()=="Custom Study…")
    menu.aboutToShow.emit()
    yield lambda: action.isEnabled()
    action.trigger()
    yield visible("Available new cards")
    yield input_value("#custom-study [data-slot=select-trigger]","cram")
    yield input_value("#custom-study input[type=number]","20")
    yield input_value("[data-slot=select-trigger][aria-label='Rule for planets']","include")
    yield visible("Include planets")
    window.grab().save(str(base/"custom-study-wide.png"))
    window.resize(320,640)
    yield """(()=>{const d=document.querySelector('.detail-drawer');
        const b=d?.querySelector('[form=custom-study]')?.getBoundingClientRect();
        const body=d?.querySelector('.drawer-body');
        return body && body.scrollWidth===body.clientWidth && b && b.right<=innerWidth && b.bottom<=innerHeight &&
            d.querySelector('[aria-label="Rule for planets"]')?.dataset.value==='include'})()"""
    window.grab().save(str(base/"custom-study-compact.png"))
    yield button("Create session")
    yield visible("2 cards in this session")
    did = col.decks.id_for_name(col.tr.custom_study_custom_study_session())
    assert did and col.decks.card_count(did,False)==2
    yield button("View session")
    yield visible("Filtered cards")
    yield button("Study deck")
    yield lambda: aqt.mw.state=="review" and aqt.mw.reviewer.card is not None
    assert aqt.mw.reviewer.card.did == did
    assert aqt.mw.reviewer.card.odid == home
    print("Verified desktop menu, tag-filtered custom study, compact draft, and independent reviewer.",flush=True)
    aqt.mw.close()


run(exercise)
