"""Present field preferences and carry sticky values within an open collection session."""
from copy import deepcopy
from anki.collection import OpChanges
from weakref import WeakKeyDictionary

_previous = WeakKeyDictionary()


def remember(col, note):
    _previous.setdefault(col, {})[note.mid] = note.guid


def previous_notes(col):
    return _previous.get(col, {})


def set_field_pin(col, model_id, name, pinned):
    model = deepcopy(col.models.get(model_id))
    if model:
        for field in model["flds"]:
            if field["name"] == name:
                if field["sticky"] == pinned:
                    return OpChanges()
                field["sticky"] = pinned
                return col.models.update_dict(model)
    raise ValueError("This field changed. Reopen the editor to load the current note type.")
