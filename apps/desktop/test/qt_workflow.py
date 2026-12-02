"""Drive the visible Orbit WebEngine page and native Qt dialogs in a test profile."""
import json
import os
from pathlib import Path
import sys
import time
import traceback

import aqt
from aqt.qt import QApplication, QTimer
import host


def button(label, scope="document"):
    return f"""(()=>{{
      const buttons = {scope}?.querySelectorAll('button:enabled') || [];
      const target = [...buttons].find(b => (b.getAttribute('aria-label') || b.textContent).trim() === {json.dumps(label)});
      target?.click();
      return !!target;
    }})()"""


def choose_option(trigger, value):
    return f"""(()=>{{const el={trigger};if(!el || el.disabled)return false;
      const popup=document.getElementById(el.getAttribute('aria-controls'));
      if(!popup || el.getAttribute('aria-expanded')!=='true'){{el.click();return false;}}
      const option=[...popup.querySelectorAll('[role=option]')].find(node=>node.dataset.value==={json.dumps(str(value))});
      if(!option)return false;
      option.dispatchEvent(new PointerEvent('pointerdown',{{bubbles:true,pointerType:'mouse',button:0}}));
      option.click();return true}})()"""


def input_value(selector, value):
    if '[data-slot=select-trigger]' in selector:
        return choose_option(f"document.querySelector({json.dumps(selector)})", value)
    return f"""(()=>{{const el=document.querySelector({json.dumps(selector)});if(!el)return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,{json.dumps(str(value))});
      el.dispatchEvent(new Event('input',{{bubbles:true}}));return true}})()"""


def paste_source(selector, value, append=False):
    return f"""(()=>{{const el=document.querySelector({json.dumps(selector)});if(!el)return false;
      el.focus();const range=document.createRange();range.selectNodeContents(el);
      if({json.dumps(append)})range.collapse(false);
      const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
      const data=new DataTransfer();data.setData('text/plain',{json.dumps(value)});
      el.dispatchEvent(new ClipboardEvent('paste',{{bubbles:true,cancelable:true,clipboardData:data}}));return true}})()"""


def fill_field(index, text):
    return f"""(()=>{{const field=document.querySelector('#note-field-{index}[contenteditable=true]');
      if (!field) return false;
      field.textContent={json.dumps(text)};
      field.dispatchEvent(new InputEvent('input',{{bubbles:true}}));return true}})()"""


def visible(value):
    return f"document.body?.innerText.includes({json.dumps(value)})"


class Driver:
    def __init__(self, window, exercise):
        self.window = window
        self.page = window.centralWidget().page()
        self.steps = exercise(window, Path(os.environ["ORBIT_DATA_DIR"]))
        self.passed = False
        self.next_step()

    def next_step(self):
        try:
            self.condition = next(self.steps)
        except StopIteration:
            self.passed = True
            self.window.close()
            return
        except Exception:
            traceback.print_exc()
            QApplication.exit(2)
            return
        self.deadline = time.monotonic() + 25
        self.poll()

    def poll(self):
        if time.monotonic() > self.deadline:
            print("Timed out waiting for", self.condition, flush=True)
            print("Visible windows:", [w.windowTitle() for w in QApplication.topLevelWidgets() if w.isVisible()], flush=True)
            self.page.runJavaScript("document.body?.innerText.slice(-1500)", lambda text: (print("Workspace:", text, flush=True), QApplication.exit(3)))
            return
        if callable(self.condition):
            try:
                ready = self.condition()
            except Exception:
                traceback.print_exc()
                QApplication.exit(2)
                return
            QTimer.singleShot(80, self.next_step if ready else self.poll)
        else:
            self.page.runJavaScript(self.condition, lambda ok: QTimer.singleShot(
                80, self.next_step if ok else self.poll))


def run(exercise):
    driver = None

    def wait_for_window():
        nonlocal driver
        for window in QApplication.topLevelWidgets():
            if isinstance(window, host.Workspace) and window.isVisible():
                driver = Driver(window, exercise)
                return
        QTimer.singleShot(100, wait_for_window)

    aqt.gui_hooks.profile_did_open.append(lambda: QTimer.singleShot(0, wait_for_window))
    host.run()
    if not driver or not driver.passed:
        sys.exit(1)
