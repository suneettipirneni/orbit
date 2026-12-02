import os
from pathlib import Path
import anki.lang
from aqt.profiles import ProfileManager


def profile_base():
    base = Path(os.environ["ORBIT_DATA_DIR"]).resolve()
    base.mkdir(parents=True, exist_ok=True)
    # Initialize a new Orbit profile in the system language. It is editable in Preferences.
    if not (base / "prefs21.db").exists():
        lang = anki.lang.get_def_lang()[1]
        anki.lang.set_lang(lang)
        pm = ProfileManager(base)
        pm.setupMeta()
        pm.setLang(lang)
        pm.db.close()
    return base
