import time

from aqt.qt import QApplication

from card_preview import CardPreview
from move_workflow import MoveWorkflow
from notes_workflow import NotesWorkflow


class BrowserWorkflow:
    def __init__(self, base):
        self.base = base
        self.notes = NotesWorkflow(base)
        self.move = MoveWorkflow(base)
        self.state = "notes"
        self.seen = {}

    def painted(self):
        return time.monotonic() - self.seen.setdefault(self.state, time.monotonic()) > 0.5

    def advance(self, result, window, page):
        state = self.state
        if state == "notes":
            if self.notes.advance(result, window, page):
                self.state = "browse"
        elif state == "browse" and "matching cards" in result["text"] and result["docked"]:
            page.runJavaScript("[...document.querySelectorAll('.browser-table tbody button')].find(b=>b.textContent.includes('Great Red Spot')).click()")
            self.state = "selected"
        elif state == "selected" and "Jupiter" in result["text"] and self.painted():
            assert result["footer"]
            window.grab().save(str(self.base / "card-browser.png"))
            page.runJavaScript("document.querySelector('.card-info-link').click()")
            self.state = "cardInfo"
        elif state == "cardInfo" and "Review log" in result["text"] and self.painted():
            assert all(word in result["text"] for word in ("Jupiter", "Again", "Easy", "2 entries", "Difficulty", "Stability", "Next due"))
            window.grab().save(str(self.base / "card-info.png"))
            self.original_size = window.size()
            page.runJavaScript("document.querySelector('.activity-period button:last-child').click()")
            window.resize(390, 850)
            self.state = "compactInfo"
        elif state == "compactInfo" and self.painted():
            page.runJavaScript("""(()=>{const period=document.querySelector('.activity-period [aria-pressed=true]'); return period?.textContent==='30d' && document.querySelectorAll('.info-history tbody tr').length===2;})()""", self.checked_period)
            window.grab().save(str(self.base / "card-info-reviewed-compact.png"))
            window.resize(self.original_size)
            page.runJavaScript("""document.querySelector('[aria-label="Back to card browser"]').click()""")
            self.state = "fromInfo"
        elif state == "fromInfo" and result["footer"] and "Jupiter" in result["text"]:
            self.click_action(page, "Preview")
            self.state = "previewFront"
        elif state in ("previewFront", "previewBack"):
            preview = self.visible(CardPreview)
            if preview:
                assert preview.isWindow() and window.isVisible()
                assert preview.card().note()["Back"] == "Jupiter"
                def inspect(text):
                    if self.state != state or not text:
                        return
                    if state == "previewFront" and "Great Red Spot" in text:
                        preview.grab().save(str(self.base / "preview.png"))
                        self.state = "previewBack"
                        preview._next.click()
                    elif state == "previewBack" and "Jupiter" in text:
                        import aqt
                        assert aqt.mw.col.db.scalar("select count() from revlog where ease > 0") == 2
                        preview.close()
                        self.click_action(page, "Edit note")
                        self.state = "editor"
                preview._web.page().runJavaScript("document.querySelector('#qa')?.innerText || ''", inspect)
        elif state == "editor" and "Save changes" in result["text"] and self.painted():
            assert result["editorFocused"], {k:result[k] for k in ("activeId","activeTag","hasModal","boldEnabled")}
            page.runJavaScript("""
                const field = document.querySelector('[role=textbox][aria-labelledby="note-field-1-label"]');
                field.focus();
                field.textContent = "Jupiter, a gas giant";
                field.dispatchEvent(new InputEvent('input', {bubbles:true}));

            """)
            self.state = "saving"
        elif state == "saving" and self.painted():
            window.grab().save(str(self.base / "note-editor.png"))
            def submit(ready):
                if ready and self.state == "saving":
                    self.state = "saved"
                    page.runJavaScript("document.querySelector('.note-form').requestSubmit()")
            page.runJavaScript("!!document.querySelector('.note-form button[type=submit]:enabled')", submit)
        elif state == "saved" and not result["dialog"] and "Jupiter, a gas giant" in result["text"]:
            import aqt
            ids = aqt.mw.col.find_notes('"Back:Jupiter, a gas giant"')
            assert len(ids) == 1
            self.click_action(page, "Edit note")
            self.state = "reopenEditor"
        elif state == "reopenEditor" and result["dialog"] and self.painted():
            def close_edit(saved):
                if self.state == "reopenEditor" and saved:
                    self.state = "compact"
                    page.runJavaScript("document.querySelector('.note-form button[data-dismiss]').click()")
                    window.resize(980, 760)
            page.runJavaScript("document.querySelector('#note-field-1')?.textContent === 'Jupiter, a gas giant'", close_edit)
        elif state == "compact" and not result["inline"] and not result["drawer"]:
            page.runJavaScript("""
                const input = document.querySelector('input[aria-label="Search cards"]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'deck:Astronomy Jupiter');
                input.dispatchEvent(new Event('input',{bubbles:true}));
                input.form.requestSubmit();
            """)
            self.state = "filtered"
        elif state == "filtered" and "1 matching card" in result["text"] and "matching cards" not in result["text"]:
            page.runJavaScript("document.querySelector('.browser-table tbody button').click()")
            self.state = "drawer"
        elif state == "drawer" and result["drawer"] and "Jupiter" in result["text"] and self.painted():
            assert result["footer"]
            window.grab().save(str(self.base / "card-browser-compact.png"))
            window.resize(980, 260)
            self.state = "scroll"
        elif state == "scroll" and self.painted():
            def verify_scroll(ok):
                if self.state == "scroll" and ok:
                    self.state = "dismissed"
                    page.runJavaScript("document.querySelector('.close-drawer').click()")
            page.runJavaScript("""(()=>{
                const body=document.querySelector('.drawer-body'), footer=document.querySelector('.drawer-footer');
                const bottom=footer.getBoundingClientRect().bottom; body.scrollTop=body.scrollHeight;
                return body.scrollTop>0 && footer.getBoundingClientRect().bottom===bottom && Math.abs(bottom-innerHeight)<2;
            })()""", verify_scroll)
        elif state == "dismissed" and not result["drawer"] and "Great Red Spot" in (result["focused"] or ""):
            print("CARD SEARCH, SCROLLING DRAWER FOOTER, PREVIEW AND PERSISTED NOTE EDIT VERIFIED", flush=True)
            self.state = "move"
        elif state == "move":
            return self.move.advance(result, window, page)
        return False

    @staticmethod
    def checked_period(ok):
        assert ok, "The period control and log should describe the same two reviews."

    @staticmethod
    def visible(kind):
        return next((w for w in QApplication.topLevelWidgets() if isinstance(w, kind) and w.isVisible()), None)

    @staticmethod
    def click_action(page, label):
        import json
        page.runJavaScript("[...document.querySelectorAll('.drawer-footer button')].find(b=>b.textContent===" + json.dumps(label) + ").click()")
