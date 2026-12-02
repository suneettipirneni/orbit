from time import monotonic
from aqt.operations import CollectionOp
from aqt.qt import QWebEngineView


class CompletionWorkflow:
    def __init__(self, base):
        self.base = base
        self.stage = "first question"
        self.undone = False
        self.ready_at = None
        self.browsed = False

    def advance(self, mw, window):
        col = mw.col
        if self.stage in ("first question", "restored question"):
            if mw.state == "review" and mw.reviewer.state == "question":
                assert col.db.scalar("select count() from revlog where ease>0") == 1
                stage = self.stage
                def reveal(text):
                    if self.stage == stage and text and "Great Red Spot" in text and "Jupiter" not in text:
                        self.stage = "rate"
                        mw.reviewer._showAnswer()
                mw.web.page().runJavaScript("document.querySelector('#qa')?.innerText", reveal)
        elif self.stage == "rate" and mw.reviewer.state == "answer" and mw.reviewer._states_mutated:
            def rate(text):
                if self.stage == "rate" and text and "Jupiter" in text:
                    self.stage = "final" if self.undone else "undo"
                    mw.reviewer._answerCard(4)
            mw.web.page().runJavaScript("document.querySelector('#qa')?.innerText", rate)
        elif self.stage == "browse again":
            page = window.centralWidget().page()
            def check_grid(result):
                if self.stage != "browse again" or not result or not result["question"]:
                    return
                cid = col.db.scalar("select cid from revlog where ease=1 order by id desc limit 1")
                assert result["query"] == f"cid:{cid}", result
                assert result["rows"] == 1 and "Great Red Spot" in result["question"], result
                self.browsed = True
                self.stage = "undo"
            page.runJavaScript("""({query:document.querySelector('#card-search')?.value,
                rows:document.querySelectorAll('.card-grid tbody tr').length,
                question:document.querySelector('.card-grid tbody th')?.textContent})""", check_grid)
        elif self.stage == "check newer change":
            view = mw.findChild(QWebEngineView, "orbitReviewSummary")
            if view and view.isVisible():
                def close_if_protected(protected):
                    if protected and self.stage == "check newer change":
                        assert col.decks.by_name("Created after review")
                        self.stage = "closed"
                        view.page().runJavaScript("document.querySelector('footer button:last-child').click()")
                view.page().runJavaScript("!!document.querySelector('footer button:first-child:disabled')", close_if_protected)
        elif self.stage in ("undo", "final"):
            view = mw.findChild(QWebEngineView, "orbitReviewSummary")
            if not view or not view.isVisible():
                return False
            stage = self.stage

            def inspect(result):
                if self.stage != stage or not result or not result["ready"]:
                    return
                assert result["counts"] == [1, 0, 0, 1], result
                assert "2 answers · 1 card" in result["text"]
                assert result["canUndo"] and not result["canResume"], result
                assert not mw.bottomWeb.isVisible() and not mw.toolbarWeb.isVisible()
                if stage == "undo" and not self.browsed:
                    self.stage = "browse again"
                    view.page().runJavaScript("""document.querySelector('[aria-label="Browse cards rated Again"]').click()""")
                elif stage == "undo":
                    self.undone = True
                    self.stage = "restored question"
                    view.page().runJavaScript("document.querySelector('footer button').click()")
                else:
                    if self.ready_at is None:
                        self.ready_at = monotonic()
                    if monotonic() - self.ready_at < 0.5:
                        return
                    assert not mw.web.isVisible()
                    assert view.height() >= mw.centralWidget().height() - 2
                    mw.grab().save(str(self.base / "review-complete.png"))
                    self.stage = "check newer change"
                    CollectionOp(mw, lambda c: c.decks.add_normal_deck_with_name("Created after review")).run_in_background()

            view.page().runJavaScript("""({
                ready:!!document.querySelector('.rating-distribution'),
                counts:[...document.querySelectorAll('.rating-distribution dd')].map(d=>Number(d.textContent)),
                canResume:[...document.querySelectorAll('footer button')].some(b=>b.textContent==="Resume study"),
                canUndo:!!document.querySelector('footer button:first-child:enabled'),
                text:document.body?.innerText
            })""", inspect)
        return self.stage == "closed" and not mw.isVisible() and window.isVisible()
