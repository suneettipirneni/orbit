"""Drive the real Orbit and Anki windows against the private profile created by backup-smoke.ts."""
import json
import os
from pathlib import Path
import sys
import time
import traceback
from unittest.mock import patch

import host
import aqt
from anki.cards import Card
from anki.scheduler_pb2 import CardAnswer
from aqt.qt import QApplication, Qt, QTimer

base = Path(os.environ["ORBIT_DATA_DIR"])
QApplication.setAttribute(Qt.ApplicationAttribute.AA_DontUseNativeDialogs)
stage = "start"
busy = False
nid = None
expected = None
timeout = time.monotonic() + 65


def fingerprint(col):
    return {"note":col.get_note(nid).fields,
            "cards":col.db.all("select id,nid,did,type,queue,due,ivl,reps from cards order by id"),
            "reviews":col.db.all("select id,cid,ease,ivl from revlog order by id")}


def seed():
    global nid, expected
    if expected is not None:
        return
    col = aqt.mw.col
    deck = col.decks.add_normal_deck_with_name("Night sky").id
    note = col.new_note(col.models.by_name("Basic"))
    note.fields = ["Which planet has prominent rings?", "Saturn"]
    col.add_note(note, deck)
    nid = note.id
    col.decks.select(deck)
    queued = col.sched.get_queued_cards().cards[0]
    card = Card(col, backend_card=queued.card)
    card.start_timer()
    col.sched.answer_card(col.sched.build_answer(card=card, states=queued.states, rating=CardAnswer.EASY))
    expected = fingerprint(col)
    (base / "expected.json").write_text(json.dumps({"noteId":nid, **expected}))
    aqt.mw.pm.create("Second profile")
    timer = QTimer(aqt.mw)
    timer.timeout.connect(tick)
    timer.start(120)
    aqt.mw._backup_audit_timer = timer


def click(page, label):
    page.runJavaScript("[...document.querySelectorAll('button:enabled')].find(b=>(b.getAttribute('aria-label')||b.textContent)===" + json.dumps(label) + ")?.click()")


def menu(window):
    workspace = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
    next(a for a in workspace.actions() if a.text()=="Backups…").trigger()


def advance(window, result):
    global stage, busy
    busy = False
    if not isinstance(result,dict):
        return
    text = result["text"]
    page = window.centralWidget().page()
    mw = aqt.mw
    try:
        if stage=="start" and "Night sky" in text:
            menu(window)
            stage="empty"
        elif stage=="empty" and "This profile has no backups yet" in text:
            click(page,"Backup retention settings")
            stage="preferences"
        elif stage=="preferences" and result["dialog"] and "Backups to keep" in text:
            assert not any(type(w).__name__=="Preferences" and w.isVisible() for w in QApplication.topLevelWidgets())
            page.runJavaScript("""document.querySelector('#backup-daily').value='15';
                document.querySelector('#backup-minimumMinutes').value='45';
                document.querySelector('#backup-daily').form.requestSubmit()""")
            stage="retentionSaved"
        elif stage=="retentionSaved" and "15 daily" in text:
            assert mw.col.get_preferences().backups.minimum_interval_mins == 45
            click(page,"Create backup")
            stage="create"
        elif stage=="create" and result["ready"] and "Backup created." in text:
            assert len(list(Path(mw.pm.backupFolder()).glob("*.colpkg"))) == 1
            (Path(mw.pm.profileFolder()) / "collection.media" / "later.txt").write_text("Keep this file")
            mw.col.remove_notes([nid])
            did = mw.col.decks.add_normal_deck_with_name("After snapshot").id
            late = mw.col.new_note(mw.col.models.by_name("Basic"))
            late.fields = ["Added later", "Remove on restore"]
            mw.col.add_note(late,did)
            mw.col.decks.select(did)
            q=mw.col.sched.get_queued_cards().cards[0]
            card=Card(mw.col,backend_card=q.card)
            card.start_timer()
            mw.col.sched.answer_card(mw.col.sched.build_answer(card=card,states=q.states,rating=CardAnswer.GOOD))
            assert mw.col.db.scalar("select count(*) from revlog where cid=?",card.id)==1
            page.runJavaScript("document.querySelector('[aria-label=\"Refresh backups\"]').click()")
            stage="changed"
        elif stage=="changed" and result["counts"] and result["counts"][0][-2:] == ["3","2"]:
            window.grab().save(str(base/"backups-wide.png"))
            click(page,"Restore backup…")
            stage="cancel"
        elif stage in ("cancel","confirm") and result["dialog"] and "Changes since this backup will be lost" in text:
            if stage=="cancel":
                window.grab().save(str(base/"backup-restore-dialog.png"))
            accept = stage=="confirm"
            stage = "restore" if accept else "declined"
            click(page,"Restore backup" if accept else "Cancel")
        elif stage=="declined" and result["ready"]:
            assert not mw.restoring_backup
            assert mw.col.find_cards('"Front:Added later"')
            window.resize(750,740)
            stage="narrow"
        elif stage=="narrow" and not result["panel"]:
            page.runJavaScript("document.querySelector('.backup-table tbody button').click()")
            stage="drawer"
        elif stage=="drawer" and result["ready"] and result["drawer"]:
            window.grab().save(str(base/"backups-compact.png"))
            click(page,"Restore backup…")
            stage="confirm"
        elif stage=="restore" and "Study queue" in text and "Night sky" in text:
            assert not result["panel"] and not result["dialog"]
            assert fingerprint(mw.col)==expected
            assert mw.restoring_backup and not mw._can_sync_unattended()
            with patch("aqt.main.QueryOp") as query:
                mw.on_periodic_backup_timer()
                query.assert_not_called()
                mw.on_create_backup_now()
                query.assert_called_once()
            assert (Path(mw.pm.profileFolder()) / "collection.media" / "later.txt").read_text() == "Keep this file"
            assert not mw.col.decks.by_name("After snapshot")
            print("RESTORED ORIGINAL NOTE, CARD SCHEDULE AND REVIEW LOG", flush=True)
            window.resize(1240,800)
            click(page,"Add note")
            stage="editor"
        elif stage=="editor" and result["dialog"]:
            action=mw.form.actionSwitchProfile
            assert any(a.menu() and action in a.menu().actions() for a in window.menuBar().actions())
            stage="switchSecond"
            QTimer.singleShot(0,action.trigger)
        elif stage=="second" and "Study queue" in text and "Second profile" in text:
            assert not result["dialog"] and "Night sky" not in text, (mw.pm.name, result)
            menu(window)
            stage="secondBackups"
        elif stage=="secondBackups" and "This profile has no backups yet" in text:
            stage="switchFirst"
            QTimer.singleShot(0,mw.form.actionSwitchProfile.trigger)
        elif stage=="first" and "Study queue" in text and "Night sky" in text:
            assert not result["dialog"] and fingerprint(mw.col)==expected
            print("PROFILE SWITCH AND BACKUP ISOLATION VERIFIED",flush=True)
            stage="done"
            window.close()
    except Exception:
        traceback.print_exc()
        QApplication.exit(2)


def tick():
    global stage,busy
    try:
        if stage=="done":
            return
        if time.monotonic()>timeout:
            raise RuntimeError("Backup audit timed out at "+stage)
        mw=aqt.mw
        if stage in ("switchSecond","switchFirst") and mw.state=="profileManager" and mw.profileDiag.isVisible():
            name="Second profile" if stage=="switchSecond" else "User 1"
            stage="second" if stage=="switchSecond" else "first"
            mw.profileForm.profiles.setCurrentRow(mw.pm.profiles().index(name))
            mw.profileForm.login.click()
            return
        win=next((w for w in QApplication.topLevelWidgets() if isinstance(w,host.Workspace) and w.isVisible()),None)
        if win and not busy:
            busy=True
            win.centralWidget().page().runJavaScript("""({
            text:document.body?.innerText||'',ready:[...document.querySelectorAll('button:enabled')].some(b=>(b.getAttribute('aria-label')||b.textContent)==='Restore backup…'),
            counts:[...document.querySelectorAll('.backup-comparison tbody tr')].map(r=>[...r.children].map(c=>c.textContent)),
            panel:!!document.querySelector('.detail-surface'),drawer:!!document.querySelector('.detail-drawer'),dialog:!!document.querySelector('[data-slot=dialog-content][data-open]')
            })""", lambda result:advance(win,result))
    except Exception:
        traceback.print_exc()
        QApplication.exit(3)


aqt.gui_hooks.profile_did_open.append(seed)
host.run()
if stage!="done":
    sys.exit(1)
