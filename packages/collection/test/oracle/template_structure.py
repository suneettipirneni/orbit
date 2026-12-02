"""Keep original template ordinals so Anki can migrate existing cards on save."""
from copy import deepcopy


def revised_templates(col, model, args):
    original = model["tmpls"]
    edits = args["templates"]
    order = args.get("templateOrder")
    if order is None:
        if [t["name"] for t in edits] != [t["name"] for t in original]:
            raise ValueError("The card types do not match the note type.")
        order = list(range(len(original)))
    else:
        if model["type"]:
            raise ValueError("Cloze note types generate their cards from deletion numbers.")
        sources = [i for i in order if i is not None]
        if (not edits or len(edits) != len(order) or len(set(sources)) != len(sources)
                or any(type(i) is not int or not 0 <= i < len(original) for i in sources)):
            raise ValueError("Invalid original card type positions.")
        names = [t["name"] for t in edits]
        if any(not name.strip() or any(c in name for c in '\x00\x1f\n\r"') for name in names):
            raise ValueError("Enter a card type name without quotes or line breaks.")
        if len(set(name.strip().casefold() for name in names)) != len(names):
            raise ValueError("Each card type needs a unique name.")

    templates = []
    for index, edit in zip(order, edits):
        template = deepcopy(original[index]) if index is not None else col.models.new_template(edit["name"])
        template.update(name=edit["name"], qfmt=edit["front"], afmt=edit["back"])
        templates.append(template)
    return templates


def check_removals(col, model, args):
    order = args.get("templateOrder")
    if order is None:
        return
    removed_counts = [col.models.template_use_count(model["id"], i)
                      for i in range(len(model["tmpls"])) if i not in order]
    if removed_counts and removed_counts != args.get("confirmedRemovalCounts"):
        raise ValueError("Review the affected cards before removing a card type. Reopen the template editor to update the counts.")
