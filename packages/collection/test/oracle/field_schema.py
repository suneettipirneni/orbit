"""Map field changes to Anki's original ordinals for a lossless note migration."""
from copy import deepcopy

from anki.errors import CardTypeError
from anki.collection import StripHtmlMode
from template_layout import model_for, revision

OPTIONS = ("font", "size", "rtl", "sticky", "plainText", "collapsed", "excludeFromSearch", "description")


def settings(field):
    return {key: field[key] for key in OPTIONS}


def changed_fields(col, model, args):
    original = model["flds"]
    rows = []
    used = set()
    names = set()
    for row in args["fields"]:
        index = row["source"]
        if index is not None and (not 0 <= index < len(original) or index in used):
            raise ValueError("The field list contains an invalid original position.")
        if index is not None:
            used.add(index)
        name = row["name"].strip()
        if not name or name[0] in "#^/" or any(ch in name for ch in ':{}"\x00\x1f\n\r'):
            raise ValueError("Enter a valid field name without template delimiters.")
        if name.casefold() in names:
            raise ValueError("Field names must be unique.")
        names.add(name.casefold())
        field = deepcopy(original[index]) if index is not None else col.models.new_field(name)
        field.update(settings(row), name=name)
        rows.append(field)
    removed = [field for i, field in enumerate(original) if i not in used]
    if any(field["preventDeletion"] for field in removed):
        raise ValueError("A required field cannot be removed.")
    if removed and col.models.use_count(model) != args.get("confirmedRemovalCount"):
        raise ValueError("Review the current note count before removing fields. Reopen Manage fields.")
    return rows


def save_fields(col, args):
    model = deepcopy(model_for(col, args["modelId"]))
    if revision(col, model) != args["revision"]:
        raise ValueError("This note type changed. Reopen Manage fields to load its latest fields.")
    name = args["name"].strip()
    if not name or any(ch in name for ch in "\n\r\x00\x1f"):
        raise ValueError("Enter a valid note type name.")
    if col.models.id_for_name(name) not in (None, model["id"]):
        raise ValueError("A note type already has this name.")
    fields = changed_fields(col, model, args)
    sort = args["sortIndex"]
    if not 0 <= sort < len(fields):
        raise ValueError("Choose a sort field.")
    model.update(name=name, flds=fields)
    # The backend remaps the legacy sort index from the pre-migration field order.
    if fields[sort]["ord"] is not None:
        model["sortf"] = fields[sort]["ord"]
    try:
        changes = col.models.update_dict(model)
    except CardTypeError as exc:
        raise ValueError(col._backend.strip_html(text=str(exc), mode=StripHtmlMode.NORMAL)) from exc
    if fields[sort]["ord"] is None:
        current = deepcopy(col.models.get(model["id"]))
        if current["sortf"] != sort:
            step = col.undo_status().last_step
            current["sortf"] = sort
            try:
                col.models.update_dict(current)
            except Exception:
                col.undo()
                raise
            return col.merge_undo_entries(step)
    return changes
