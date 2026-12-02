"""Operate the Orbit builder through its macOS menu and Qt WebEngine page."""
import json


class FilteredWorkflow:
    def __init__(self):
        self.stage = "open"
        self.did = None

    @staticmethod
    def click(page, title):
        page.runJavaScript("[...document.querySelectorAll('button:enabled')].find(b=>b.textContent===" + json.dumps(title) + ")?.click()")

    def advance(self, mw, window, page, text):
        if self.stage == "open":
            menu = next(a.menu() for a in window.menuBar().actions() if a.text().replace("&","") == "Workspace")
            next(a for a in menu.actions() if "New Filtered Deck" in a.text()).trigger()
            self.stage = "load"
        elif self.stage == "load" and "Preview cards" in text:
            page.runJavaScript("""const query=document.querySelector('input[aria-label="Search expression"]');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(query,'deck:Japanese');
                query.dispatchEvent(new Event('input',{bubbles:true}));""")
            self.click(page, "Preview cards")
            self.stage = "preview"
        elif self.stage == "preview" and "2 eligible cards" in text:
            assert "What does 星 mean?" in text
            self.click(page, "Create filtered deck")
            self.stage = "built"
        elif self.stage == "built" and "Edit filter" in text:
            self.did = next(d.id for d in mw.col.decks.all_names_and_ids() if mw.col.decks.get(d.id)["dyn"])
            assert self.count(mw) == 2
            self.click(page, "Empty deck")
            self.stage = "empty"
        elif self.stage == "empty" and self.count(mw) == 0 and "0 cards" in text:
            self.click(page, "Rebuild deck")
            self.stage = "rebuilt"
        elif self.stage == "rebuilt" and self.count(mw) == 2 and "2 cards" in text:
            self.click(page, "Empty deck")
            self.stage = "finish"
        elif self.stage == "finish" and self.count(mw) == 0 and "0 cards" in text:
            assert len(mw.col.find_cards("deck:Japanese")) == 2
            print("FILTERED DECK MENU, PREVIEW, BUILD, EMPTY AND REBUILD VERIFIED", flush=True)
            return True
        return False

    def count(self, mw):
        return mw.col.db.scalar("select count(*) from cards where did=?", self.did)
