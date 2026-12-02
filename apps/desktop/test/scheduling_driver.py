from qt_workflow import input_value
import aqt
from astronomy_fixture import add_note, schedule
from qt_workflow import run, button, visible

from anki.scheduler.v3 import CardAnswer


def exercise(window, base):
    yield visible("Study queue")
    col = aqt.mw.col
    deck = col.decks.add_normal_deck_with_name("Astronomy").id
    terms = [
        ("Aphelion", "Farthest point from the Sun"), ("Perihelion", "Closest point to the Sun"),
        ("Apogee", "Farthest point from Earth"), ("Perigee", "Closest point to Earth"),
        ("Ecliptic", "Apparent yearly path of the Sun"), ("Zenith", "Point directly overhead"),
        ("Nadir", "Point directly below"), ("Meridian", "Great circle through both poles and the zenith"),
        ("Declination", "Angle north or south of the celestial equator"), ("Azimuth", "Angle around the horizon"),
        ("Altitude", "Angle above the horizon"), ("Equinox", "Sun crosses the celestial equator"),
        ("Solstice", "Sun reaches its greatest declination"), ("Transit", "Passage across the meridian"),
        ("Conjunction", "Objects share celestial longitude"), ("Opposition", "Objects are separated by 180° in longitude"),
        ("Elongation", "Angular separation from the Sun"), ("Sidereal day", "Rotation relative to distant stars"),
        ("Solar day", "Time between successive solar transits"), ("Parallax", "Apparent shift with viewpoint"),
    ]
    ids = [add_note(front, back, deck).cards()[0].id for front,back in terms]
    col._backend.grade_now(card_ids=ids[1::3],rating=CardAnswer.EASY)
    col._backend.grade_now(card_ids=ids[2::3],rating=CardAnswer.AGAIN)
    before = [schedule(col,cid) for cid in ids]
    window.resize(1280,760)
    yield button("Card browser")
    for index in (0, 1, 2, 5, 6):
        yield f"(()=>{{const c=document.querySelectorAll('.browser-table tbody [role=checkbox]')[{index}];if(!c)return false;c.click();return true}})()"
    checked = set()
    window.centralWidget().page().runJavaScript(
        """Array.from(document.querySelectorAll('.browser-table tbody [role=checkbox][aria-checked=true]'),
        el=>el.closest('tr').querySelector('th button').id.slice(5)).join(',')""",
        lambda value: checked.update(int(cid) for cid in value.split(',') if cid))
    yield lambda: len(checked) == 5
    menu = next(action.menu() for action in window.menuBar().actions() if action.text().replace("&","") == "Workspace")
    schedule_action = next(action for action in menu.actions() if action.text() == "Schedule Selected Cards…")
    menu.aboutToShow.emit()
    yield lambda: schedule_action.isEnabled()
    schedule_action.trigger()
    yield button("In a week")
    yield "document.querySelector('.inline-detail #schedule-cards [aria-describedby=due-hint]')?.value==='7'"
    yield """(()=>{const buttons=[...document.querySelectorAll('.batch-toolbar button')];
    const tops=buttons.map(b=>b.getBoundingClientRect().y);return tops.length>0 && Math.max(...tops)-Math.min(...tops)<6})()"""
    window.grab().save(str(base/"scheduling-wide.png"))
    window.resize(390,690)
    yield "!!document.querySelector('.detail-drawer #schedule-cards [aria-describedby=due-hint]')"
    yield input_value("#schedule-cards [data-slot=select-trigger]", "reset")
    yield visible("Restore original position")
    yield "Math.abs(document.querySelector('.detail-drawer').getBoundingClientRect().right-innerWidth)<1"
    window.grab().save(str(base/"scheduling-compact.png"))
    yield button("Reset to new")
    yield visible("Reset 5 cards to new.")
    assert all(col.get_card(cid).type == 0 for cid in checked)
    assert all(schedule(col,cid)==record for cid,record in zip(ids,before) if cid not in checked)
    yield button("Undo")
    yield visible("Scheduling change undone.")
    assert before == [schedule(col,cid) for cid in ids]
    print("Verified desktop scheduling, responsive panel, mixed learning states and undo.",flush=True)

run(exercise)
