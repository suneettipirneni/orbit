"""Runs in a dedicated Qt process and an isolated profile created by smoke.ts."""
import json
import os
import sys
import time
import traceback
from pathlib import Path

import host
import aqt
from aqt.qt import QApplication, QTimer
from collection_api import create_deck
from browser_workflow import BrowserWorkflow
from completion_workflow import CompletionWorkflow
from early_finish_workflow import EarlyFinishWorkflow
from filtered_workflow import FilteredWorkflow
from native_tools_workflow import NativeToolsWorkflow

base = Path(os.environ["ORBIT_DATA_DIR"])
relaunch = (base / "reviewed.marker").exists()
state = "library"
busy = False
deadline = time.monotonic() + 45
first_seen = {}
browser_flow = BrowserWorkflow(base)
completion_flow = CompletionWorkflow(base)
empty_session = EarlyFinishWorkflow(base, [0, 0, 0, 0])
partial_session = EarlyFinishWorkflow(base, [1, 0, 0, 0])
native_tools = NativeToolsWorkflow()
filtered_flow = FilteredWorkflow()


def painted(label):
    # WebEngine's compositor presents the new pixels after the DOM is observable.
    return time.monotonic() - first_seen.setdefault(label, time.monotonic()) > 0.5


def seed():
    if relaunch:
        return
    col = aqt.mw.col
    col.set_config("savedFilters", {"Astronomy queue": "deck:Astronomy (is:new OR is:due)", "Botany vocabulary": "deck:Botany", "Japanese reverse cards": "deck:Japanese card:2", "Marked for review": "flag:4"})
    col.set_config("fsrs", True)
    col.set_config("flagLabels", {"4": "Revisit"})
    did = create_deck(col, "Astronomy").id
    note = col.new_note(col.models.by_name("Basic"))
    note["Front"], note["Back"] = "Which planet has the Great Red Spot?", "Jupiter"
    note.tags = ["astronomy", "solar-system"]
    col.add_note(note, did)
    for name in ("Astronomy::Observations log", "Botany", "Art history", "Japanese", "Mathematics"):
        create_deck(col, name)
    for deck, front, back in (
        ("Botany", "Which layer carries sugars in vascular plants?", "Phloem"),
        ("Japanese", "What does 星 mean?", "Star"),
        ("Mathematics", "What is the derivative of sin x?", "cos x"),
        ("Art history", "Who painted The Starry Night?", "Vincent van Gogh"),
        ("Botany", "What is the leaf's main photosynthetic tissue?", "Mesophyll"),
    ):
        model = "Basic (and reversed card)" if deck == "Japanese" else "Basic"
        example = col.new_note(col.models.by_name(model))
        if deck == "Botany":
            example.tags = ["botany", "physiology"] if back == "Phloem" else ["botany"]
        if deck == "Japanese":
            example.tags = ["japanese", "vocabulary"]
        example["Front"], example["Back"] = front, back
        col.add_note(example, col.decks.by_name(deck)["id"])


def advance(result):
    global state, busy
    busy = False
    try:
        if not isinstance(result, dict):
            return
        mw = aqt.mw
        window = next(w for w in QApplication.topLevelWidgets() if isinstance(w, host.Workspace))
        page = window.centralWidget().page()
        if state == "statistics" and "Due forecast" in result["text"] and painted("statistics"):
            assert all(action in window.menuBar().actions() for action in mw.menuBar().actions()), "Missing upstream Anki menu"
            assert "2" in result["text"]
            window.grab().save(str(base / "statistics-native.png"))
            mw.onStats()
            state = "graphs"
            return
        if state == "graphs":
            graph = next((w for w in QApplication.topLevelWidgets() if type(w).__name__ == "NewDeckStats" and w.isVisible()), None)
            if graph and painted("graphs"):
                assert graph.form.web and graph.form.buttonBox
                graph.reject()
                state = "nativeTools"
            return
        if state == "nativeTools":
            if native_tools.advance(mw, window):
                print("SHARED MENUS, NATIVE GRAPHS, NOTE TYPES, PREFERENCES AND ADD-ONS VERIFIED", flush=True)
                state = "filteredDeck"
            return
        if state == "filteredDeck":
            if filtered_flow.advance(mw, window, page, result["text"]):
                menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
                next(a for a in menu.actions() if "Saved Searches" in a.text()).trigger()
                state = "savedSearches"
            return
        if state == "savedSearches" and "Japanese reverse cards" in result["text"] and result["docked"] and painted("saved-list"):
            window.grab().save(str(base / "saved-searches-wide.png"))
            page.runJavaScript("document.querySelector('.drawer-footer button').click()")
            state = "browser"
            return
        if state == "browser":
            if browser_flow.advance(result, window, page):
                state = "done"
                window.close()
            return
        if state == "library" and "Study queue" in result["text"] and painted("library"):
            if relaunch:
                assert "Pinned decks" in result["text"] or mw.col.get_config("orbitPinnedDecks", [])
                assert result["rail"], "Sidebar did not restore"
                assert any(d.name == "Astronomy::Observations" for d in mw.col.decks.all_names_and_ids()), "Created subdeck missing"
                assert mw.col.db.scalar("select count() from revlog where ease > 0") == 2
                print("COLD RESTART VERIFIED", flush=True)
                menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
                next(a for a in menu.actions() if "Statistics" in a.text()).trigger()
                state = "statistics"
                return
            assert "Astronomy" in result["text"]
            assert result["footer"], "Deck actions should be docked"
            assert result["docked"], "Detail panel must fill the workspace height beside the list toolbar"
            page.runJavaScript("document.querySelector('[aria-label=\"Close details\"]').click()")
            state = "undocked"
        elif state == "undocked" and not result["inline"] and result["focused"] == "Art history" and painted("full-list"):
            window.grab().save(str(base / "deck-list.png"))
            page.runJavaScript("[...document.querySelectorAll('tr button')].find(b=>b.textContent==='Astronomy').click()")
            state = "redocked"
        elif state == "redocked" and result["docked"] and "Study deck" in result["text"] and painted("redocked"):
            page.runJavaScript("document.querySelector('[aria-label=\"Pin deck\"]').click()")
            state = "pin"
        elif state == "pin" and "Pinned decks" in result["text"] and painted("pinned"):
            window.grab().save(str(base / "workspace.png"))
            assert window.menuBar().isNativeMenuBar() or sys.platform != "darwin"
            menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
            next(a for a in menu.actions() if "New Deck" in a.text()).trigger()
            state = "dialog"
        elif state == "dialog" and result["dialog"] and painted("new-deck"):
            page.runJavaScript("""
                const input = document.querySelector('[data-slot=dialog-content] input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input,'Astronomy::Observations');
                input.dispatchEvent(new Event('input', {bubbles: true}));
            """)
            state = "save"
        elif state == "save" and result["canSave"] and painted("deck-filled"):
            window.grab().save(str(base / "new-deck.png"))
            page.runJavaScript("document.querySelector('[data-slot=dialog-content] form').requestSubmit()")
            state = "created"
        elif state == "created" and "Observations" in result["text"] and not result["dialog"]:
            page.runJavaScript("document.querySelector('[aria-label=\"Collapse sidebar\"]').click()")
            state = "rail"
        elif state == "rail" and result["rail"] and painted("rail"):
            window.grab().save(str(base / "rail.png"))
            page.runJavaScript("[...document.querySelectorAll('tr button')].find(b=>b.textContent==='Astronomy').click()")
            assert result["inline"] and not result["drawer"]
            window.resize(980, 760)
            state = "narrow"
        elif state == "narrow" and not result["inline"] and not result["drawer"]:
            global table_width
            table_width = result["tableWidth"]
            page.runJavaScript("[...document.querySelectorAll('tr button')].find(b=>b.textContent==='Astronomy').click()")
            state = "drawer"
        elif state == "drawer" and result["drawer"] and painted("drawer"):
            assert result["footer"], "Drawer actions should be docked"
            assert abs(table_width - result["tableWidth"]) < 1, "Opening the drawer resized the table"
            window.grab().save(str(base / "drawer.png"))
            page.runJavaScript("document.querySelector('[aria-label=\"Close details\"]').click()")
            state = "dismissed"
        elif state == "dismissed" and not result["drawer"] and result["focused"] == "Astronomy":
            page.runJavaScript("[...document.querySelectorAll('tr button')].find(b=>b.textContent==='Astronomy').click()")
            state = "study"
        elif state == "study" and "Study deck" in result["text"]:
            page.runJavaScript("[...document.querySelectorAll('button')].find(b=>b.textContent==='Study deck').click()")
            state = "question"
        elif state == "question":
            if not empty_session.advance(mw, page):
                return
            assert window.isVisible() and mw.isVisible() and mw.isWindow()
            assert mw.reviewer.card.note()["Back"] == "Jupiter"
            def reveal_if_visible(text):
                global state
                if state == "question" and text and "Which planet has the Great Red Spot?" in text:
                    mw.grab().save(str(base / "question.png"))
                    state = "answer"
                    mw.reviewer._showAnswer()
            mw.web.page().runJavaScript("document.querySelector('#qa')?.innerText || ''", reveal_if_visible)
        elif state == "answer" and mw.reviewer.state == "answer":
            def rate_if_visible(text):
                global state
                if state == "answer" and text and "Jupiter" in text:
                    mw.grab().save(str(base / "answer.png"))
                    state = "graded"
                    mw.reviewer._answerCard(1)
            mw.web.page().runJavaScript("document.querySelector('#qa')?.innerText || ''", rate_if_visible)
        elif state == "graded" and partial_session.advance(mw, page) and completion_flow.advance(mw, window):
            (base / "reviewed.marker").touch()
            print("NATIVE MENU, RAIL AND SEPARATE REVIEW WINDOW VERIFIED", flush=True)
            state = "done"
            assert not any(type(w).__name__ == "QMessageBox" and w.isVisible() for w in QApplication.topLevelWidgets()), "Unexpected dialog open"
            window.close()
    except Exception:
        traceback.print_exc()
        QApplication.exit(2)


def tick():
    global busy
    if state == "done":
        return
    if time.monotonic() > deadline:
        print("Desktop test timed out at " + state + " / " + empty_session.stage + " / " + partial_session.stage + " / " + filtered_flow.stage + " / " + browser_flow.state + " / " + completion_flow.stage + " / " + browser_flow.notes.stage + " / " + browser_flow.move.stage, flush=True)
        QApplication.exit(3)
        return
    windows = [w for w in QApplication.topLevelWidgets() if isinstance(w, host.Workspace)]
    if windows and not busy:
        busy = True
        windows[0].centralWidget().page().runJavaScript(
            """({text:document.body?.innerText || '', rail:!!document.querySelector('.workspace.rail'),
            docked:(()=>{const aside=document.querySelector('.inline-detail'); if(!aside) return false;
            const panel=aside.getBoundingClientRect(), canvas=document.querySelector('.canvas').getBoundingClientRect(),
            bar=document.querySelector('[data-workspace-toolbar]')?.getBoundingClientRect(), list=document.querySelector('.content').getBoundingClientRect();
            return Math.abs(panel.right-canvas.right)<=1 && Math.abs(panel.bottom-canvas.bottom)<=1 &&
              Math.abs(panel.top-canvas.top)<=1 && (!bar || bar.right<=panel.left+1) && Math.abs(panel.left-list.right)<=1 &&
              !document.querySelector('.drawer-backdrop') && getComputedStyle(aside.querySelector('.drawer-body')).overflowY==='auto';})(),
            footer:(()=>{const panel=document.querySelector('.detail-surface'); const footer=panel?.querySelector('footer');
            return !!footer && Math.abs(panel.getBoundingClientRect().bottom-footer.getBoundingClientRect().bottom)<=1 &&
            footer.querySelectorAll('button').length===2;})(),
            inline:!!document.querySelector('.inline-detail'),drawer:!!document.querySelector('.detail-drawer'),
            focused:document.activeElement?.textContent, tableWidth:document.querySelector('table')?.getBoundingClientRect().width,
            activeId:document.activeElement?.id, activeTag:document.activeElement?.tagName, hasModal:!!document.querySelector('[data-slot=dialog-content][data-open]'), boldEnabled:!!document.querySelector('button[aria-label="Bold"]:enabled'),editorFocused:document.activeElement?.id==="note-field-0" && !!document.querySelector('button[aria-label="Bold"]:enabled'),
            dialog:!!document.querySelector('[data-slot=dialog-content][data-open]'),
            canSave:!!document.querySelector('[data-slot=dialog-content] button[type=submit]:not(:disabled)')})""",
            advance)


def start():
    timer = QTimer(aqt.mw)
    timer.timeout.connect(tick)
    timer.start(150)
    aqt.mw._orbit_test_timer = timer


aqt.gui_hooks.profile_did_open.append(seed)
aqt.gui_hooks.profile_did_open.append(start)
host.run()
if state != "done":
    sys.exit(1)
