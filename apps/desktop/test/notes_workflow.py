"""Exercise both browser modes on a note with two generated cards."""
import time

import aqt


class NotesWorkflow:
    def __init__(self, base):
        self.base = base
        self.stage = "switch"
        self.seen = {}

    def painted(self):
        return time.monotonic() - self.seen.setdefault(self.stage, time.monotonic()) > 0.55

    def advance(self, result, window, page):
        text = result["text"]
        select_note = "[...document.querySelectorAll('.browser-table tbody button')].find(b => b.textContent.includes('What does 星 mean?')).click()"
        if self.stage == "switch" and "matching cards" in text and result["docked"]:
            if result["rail"]:
                page.runJavaScript("document.querySelector('[aria-label=\"Expand sidebar\"]').click()")
            page.runJavaScript("[...document.querySelectorAll('.browser-scopes button')].find(b => b.textContent.trim()==='Notes').click()")
            self.stage = "notes"
        elif self.stage == "notes" and "6 matching notes" in text:
            page.runJavaScript(select_note)
            self.stage = "siblings"
        elif self.stage == "siblings" and "Card 2" in text and self.painted():
            assert "Star" in text and "Card 1" in text and result["footer"] and result["docked"]
            window.grab().save(str(self.base / "notes-wide.png"))
            page.runJavaScript("document.querySelector('.drawer-footer button').click()")
            self.stage = "edit"
        elif self.stage == "edit" and "Save changes" in text and self.painted():
            page.runJavaScript("""
                const back=document.querySelector('[role=textbox][aria-labelledby="note-field-1-label"]');
                back.textContent='A star'; back.dispatchEvent(new InputEvent('input',{bubbles:true}));
            """)
            self.stage = "save"
        elif self.stage == "save" and result["canSave"]:
            page.runJavaScript("document.querySelector('.note-form').requestSubmit()")
            self.stage = "saved"
        elif self.stage == "saved" and not result["dialog"] and "A star" in text:
            cards = aqt.mw.col.find_cards('deck:Japanese')
            assert len(cards) == 2 and all(aqt.mw.col.get_card(cid).note()["Back"] == "A star" for cid in cards)
            page.runJavaScript("[...document.querySelectorAll('.browser-scopes button')].find(b => b.textContent.trim()==='Cards').click()")
            self.stage = "keep-card"
        elif self.stage == "keep-card" and "7 matching cards" in text and "Japanese" in text:
            def check_card(selected):
                if self.stage == "keep-card" and selected in ("A star", "What does 星 mean?"):
                    self.stage = "keep-note"
                    page.runJavaScript("[...document.querySelectorAll('.browser-scopes button')].find(b => b.textContent.trim()==='Notes').click()")
            page.runJavaScript("document.querySelector('.browser-table tr[data-inspected] th button[aria-pressed=true]')?.textContent", check_card)
        elif self.stage == "keep-note" and "6 matching notes" in text and "Card 2" in text:
            window.resize(980, 760)
            self.stage = "compact"
        elif self.stage == "compact" and not result["inline"] and not result["drawer"]:
            page.runJavaScript(select_note)
            self.stage = "drawer"
        elif self.stage == "drawer" and result["drawer"] and "Card 2" in text and self.painted():
            assert result["footer"]
            window.grab().save(str(self.base / "notes-compact.png"))
            page.runJavaScript("[...document.querySelectorAll('.detail-drawer button')].find(b => b.textContent.trim()==='Show cards').click()")
            self.stage = "cards"
        elif self.stage == "cards" and "2 matching cards" in text and not result["drawer"]:
            assert "What does 星 mean?" in text and "A star" in text
            window.resize(1240, 800)
            page.runJavaScript("""
                const clearSearch=document.querySelector('#card-search');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(clearSearch,'');
                clearSearch.dispatchEvent(new Event('input',{bubbles:true})); clearSearch.form.requestSubmit();
            """)
            self.stage = "all"
        elif self.stage == "all" and "7 matching cards" in text and result["docked"]:
            print("NOTES MODE, SHARED EDIT, SIBLINGS AND COMPACT DRAWER VERIFIED", flush=True)
            return True
        return False
