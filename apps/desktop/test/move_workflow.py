"""Move two Botany cards to an existing subdeck using the native workspace."""
import time
import aqt


class MoveWorkflow:
    def __init__(self, base):
        self.base = base
        self.stage = "reset"
        self.seen = {}

    def painted(self):
        return time.monotonic() - self.seen.setdefault(self.stage, time.monotonic()) > 0.5

    def advance(self, result, window, page):
        text = result["text"]
        if self.stage == "reset":
            window.resize(1240, 800)
            page.runJavaScript("""(()=>{
                const field=document.querySelector('#card-search');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'');
                field.dispatchEvent(new Event('input',{bubbles:true})); field.form.requestSubmit();
            })()""")
            self.stage = "select"
        elif self.stage in ("select", "reselect", "select_move") and "7 matching cards" in text:
            page.runJavaScript("""[...document.querySelectorAll('.browser-table tbody tr')].filter(
                row => row.querySelector('[data-column="deck"]').textContent==='Botany'
            ).forEach(row=>row.querySelector('[role=checkbox]').click())""")
            self.stage = {"select": "flag", "reselect": "tags", "select_move": "action"}[self.stage]
        elif self.stage == "flag" and "2 selected" in text:
            page.runJavaScript("""(()=>{
                const trigger=document.querySelector('.batch-toolbar button[aria-label=More]');
                trigger.focus(); trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
            })()""")
            self.stage = "flag_menu"
        elif self.stage == "flag_menu" and "Bury until tomorrow" in text:
            page.runJavaScript("""(()=>{
                const flag=[...document.querySelectorAll('[role=menuitem]')].find(item=>item.textContent.trim()==='Flag');
                flag.focus(); flag.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
            })()""")
            self.stage = "palette"
        elif self.stage == "palette" and "Remove flag" in text and self.painted():
            window.grab().save(str(self.base / "bulk-flags.png"))
            page.runJavaScript("[...document.querySelectorAll('[role=menuitem]')].find(b=>b.textContent==='Revisit').click()")
            self.stage = "flagged"
        elif self.stage == "flagged" and "Flagged 2 cards." in text:
            assert len(aqt.mw.col.find_cards("deck:Botany flag:4")) == 2
            self.stage = "reselect"
        elif self.stage == "tags" and "2 selected" in text:
            page.runJavaScript("document.querySelector('#open-batch-tags').click()")
            self.stage = "draft_tags"
        elif self.stage == "draft_tags" and "2 selected cards · 2 notes" in text and result["docked"]:
            page.runJavaScript("""(()=>{
                const entry=document.querySelector('#batch-tags');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(entry,'fieldwork::spring');
                entry.dispatchEvent(new Event('input',{bubbles:true}));
            })()""")
            self.stage = "apply_tags"
        elif self.stage == "apply_tags" and self.painted():
            assert result["docked"] and result["footer"]
            window.grab().save(str(self.base / "tag-wide.png"))
            page.runJavaScript("document.querySelector('button[form=batch-tag-form]').click()")
            self.stage = "tagged"
        elif self.stage == "tagged" and "Updated tags on 2 notes." in text:
            assert len(aqt.mw.col.find_notes("deck:Botany tag:fieldwork::spring")) == 2
            self.stage = "select_move"
        elif self.stage == "action" and "2 selected" in text:
            page.runJavaScript("document.querySelector('#open-card-move').click()")
            self.stage = "destination"
        elif self.stage == "destination" and "Local collection" in text and result["docked"]:
            page.runJavaScript("document.querySelector('[role=radio][aria-label=\"Astronomy::Observations\"]').click()")
            self.stage = "wide"
        elif self.stage == "wide" and self.painted():
            assert result["docked"] and result["footer"]
            window.grab().save(str(self.base / "move-wide.png"))
            window.resize(980, 760)
            self.stage = "compact"
        elif self.stage == "compact" and result["drawer"] and self.painted():
            assert result["footer"]
            window.grab().save(str(self.base / "move-compact.png"))
            page.runJavaScript("[...document.querySelectorAll('.drawer-footer button')].find(b=>b.textContent==='Move 2 cards').click()")
            self.stage = "saved"
        elif self.stage == "saved" and "Moved 2 cards to Astronomy::Observations." in text and not result["drawer"]:
            assert not aqt.mw.col.find_cards("deck:Botany")
            assert len(aqt.mw.col.find_cards("deck:Astronomy::Observations")) == 2
            print("NATIVE BULK MOVE, DESTINATION AND EXACT SCOPE VERIFIED", flush=True)
            return True
        return False
