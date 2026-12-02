import os
from pathlib import Path

from qt_workflow import run, visible
from export_workflow import write_exports
from import_workflow import read_exports, import_legacy
from text_import_workflow import import_text
import aqt
from aqt.qt import QApplication, Qt

QApplication.setAttribute(Qt.ApplicationAttribute.AA_DontUseNativeDialogs)
files = Path(os.environ["ORBIT_TRANSFER_FILES"])
phase = os.environ["ORBIT_TRANSFER_PHASE"]


def exercise(window, base):
    yield visible("Study queue")
    aqt.mw.pm.profile["exportDirectory"] = str(files)
    aqt.mw.pm.profile["importDirectory"] = str(files)
    if phase == "export":
        yield from write_exports(window, base, files)
    elif phase == "import":
        yield from read_exports(base, files)
    elif phase == "legacy":
        yield from import_legacy(files)
    elif phase == "historical":
        from historical_package_workflow import update_shared_deck
        yield from update_shared_deck()
    elif phase == "finder":
        from finder_collection_workflow import import_collection
        yield from import_collection(files)
    else:
        yield from import_text(window, base, files)


run(exercise)
