"""End a review without grading the displayed card, then re-open the queue."""
from aqt.qt import QPushButton, QWebEngineView


class EarlyFinishWorkflow:
    def __init__(self, base, ratings):
        self.base = base
        self.ratings = ratings
        self.stage = "question"
        self.schedule = None
        self.resumed = False

    def advance(self, mw, workspace_page):
        ratings = self.ratings
        if self.stage == "question" and mw.state == "review" and mw.reviewer.state == "question":
            self.card_id = mw.reviewer.card.id
            self.schedule = self.read_schedule(mw)
            if any(ratings):
                self.stage = "answer"
                mw.reviewer._showAnswer()
            else:
                self.stage = "end"
        if self.stage == "answer" and mw.reviewer.state == "answer":
            self.stage = "reentering"
            # Wait for the same RPC used by the library's Study deck action to finish.
            workspace_page.runJavaScript("""void fetch('/api', {
                method:'POST', headers:{'Content-Type':'application/json',
                Authorization:'Bearer ' + sessionStorage.getItem('orbit-session')},
                body: JSON.stringify({command:'native',input:{action:'study',deckId:%d}})
            }).then(response => window.reenteredStudy = response.status)""" % mw.col.decks.selected())
        if self.stage == "reentering":
            def reentered(status):
                if self.stage != "reentering" or not status:
                    return
                assert status == 200 and mw.reviewer.state == "answer"
                assert mw.reviewer.card.id == self.card_id
                self.stage = "end"
            workspace_page.runJavaScript("window.reenteredStudy || 0", reentered)
        elif self.stage == "end":
            self.stage = "summary"
            end = mw.findChild(QPushButton, "orbitEndSession")
            assert end and end.isVisible()
            action = next(a for a in mw.form.menuTools.actions() if a.text() == "End Study Session")
            assert action.isVisible()
            if any(ratings):
                action.trigger()
            else:
                end.click()
        elif self.stage == "summary":
            summary = mw.findChild(QWebEngineView, "orbitReviewSummary")
            if summary and summary.isVisible():
                def verify(info):
                    if self.stage != "summary" or not info or info.get("title") != "Session ended":
                        return
                    assert not any(a.isVisible() and a.text() == "End Study Session" for a in mw.form.menuTools.actions())
                    assert self.read_schedule(mw) == self.schedule
                    assert info["ratings"] == (ratings if any(ratings) else [])
                    if not any(ratings):
                        assert info["subtitle"] == "No cards graded"
                    assert info["undo"] == bool(sum(ratings)), (info, self.resumed, mw.col.undo_status())
                    assert info["resume"]
                    if not self.resumed:
                        self.stage = "resuming"
                        if sum(ratings):
                            summary.page().runJavaScript("[...document.querySelectorAll('footer button')].find(b=>b.textContent==='Resume study').click()")
                        else:
                            workspace_page.runJavaScript("[...document.querySelectorAll('button')].find(b=>b.textContent==='Study deck').click()")
                    elif sum(ratings):
                        summary.grab().save(str(self.base / "review-ended.png"))
                        self.stage = "undoing"
                        summary.page().runJavaScript("document.querySelector('footer button:first-child').click()")
                    else:
                        self.stage = "closing"
                        summary.page().runJavaScript("[...document.querySelectorAll('footer button')].find(b=>b.textContent==='Close window').click()")
                summary.page().runJavaScript("""({
                    title:document.querySelector('h1')?.textContent,
                    subtitle:document.querySelector('.completion-heading p')?.textContent,
                    ratings:[...document.querySelectorAll('.rating-distribution dd')].map(el=>Number(el.textContent)),
                    resume:[...document.querySelectorAll("footer button:enabled")].some(b=>b.textContent==="Resume study"),
                    undo:[...document.querySelectorAll("footer button:enabled")].some(b=>b.textContent.includes("Undo"))
                })""", verify)
        elif self.stage == "resuming" and mw.state == "review" and mw.reviewer.state == "question":
            assert mw.reviewer.card.id == self.card_id
            assert self.read_schedule(mw) == self.schedule
            assert mw.col.db.scalar("select count() from revlog where ease>0") == sum(ratings)
            self.resumed = True
            self.stage = "end"
        elif self.stage == "closing" and not mw.isVisible():
            self.stage = "reopening"
            workspace_page.runJavaScript("[...document.querySelectorAll('button')].find(b=>b.textContent==='Study deck').click()")
        elif self.stage == "reopening" and mw.state == "review" and mw.reviewer.state == "question":
            assert mw.reviewer.card.id == self.card_id
            assert self.schedule == self.read_schedule(mw)
            self.stage = "done"
        elif self.stage == "undoing" and mw.state == "review" and mw.reviewer.state == "question":
            assert self.card_id == mw.reviewer.card.id
            assert mw.col.db.scalar("select count() from revlog where ease>0") == 0
            self.stage = "revealing"
            mw.reviewer._showAnswer()
        elif self.stage == "revealing" and mw.reviewer.state == "answer" and mw.reviewer._states_mutated:
            self.stage = "done"
            mw.reviewer._answerCard(1)
        return self.stage == "done"

    def read_schedule(self, mw):
        return mw.col.db.first("select queue, type, due, ivl, reps, lapses from cards where id=?", self.card_id)
