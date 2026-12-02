"""Map browser-selected notes to an Anki note type in one scheduler-preserving operation."""
from collections import Counter
from dataclasses import dataclass

from anki.collection import OpChanges
from note_snapshot import contents, fingerprint, resolve
from operation_tickets import OperationTickets, current_undo

selections = OperationTickets("Change note type")
plans = OperationTickets("Change note type")


@dataclass
class Selection:
    notes: list
    source_id: int
    snapshot: bytes
    card_counts: Counter


@dataclass
class Plan:
    selection: Selection
    target_id: int
    definition: tuple
    choice: tuple | None = None
    undo_step: int | None = None
    undone: bool = False


@dataclass
class Result:
    changes: OpChanges
    can_undo: bool


def scope(col, args):
    ids = resolve(col, args["mode"], args["ids"])
    notes, cards = contents(col, ids)
    source = col.models.get_single_notetype_of_notes(ids)
    counts = Counter(card[3] for card in cards)
    ticket = selections.issue(col, Selection(ids, source, fingerprint(notes, cards), counts))
    return {"ticket": ticket, "sourceId": source, "sourceName": col.models.get(source)["name"],
            "notes": len(ids), "cards": len(cards),
            "siblings": len(cards) - len(set(args["ids"])) if args["mode"] == "cards" else 0,
            "types": [{"id": m.id, "name": m.name} for m in col.models.all_names_and_ids()]}


def info_for(col, selection, target):
    return col.models.change_notetype_info(old_notetype_id=selection.source_id, new_notetype_id=target)


def definition(col, info):
    return (info.SerializeToString(), *(col._backend.get_notetype(mid).SerializeToString()
            for mid in (info.input.old_notetype_id, info.input.new_notetype_id)))


def mapping(col, args):
    selection = selections.get(col, args["ticket"])
    target = args["targetId"]
    info = info_for(col, selection, target)
    ticket = plans.issue(col, Plan(selection, target, definition(col, info)))
    return {"ticket": ticket, "fields": list(info.new_field_names), "sources": list(info.old_field_names),
            "templates": list(info.new_template_names), "oldTemplates": list(info.old_template_names),
            "fieldsMap": list(info.input.new_fields), "cardsMap": list(info.input.new_templates),
            "cardCounts": [selection.card_counts[i] for i in range(len(info.old_template_names))],
            "cloze": info.input.is_cloze}


def validate(values, expected_size, max_index):
    if not isinstance(values, list) or len(values) != expected_size or any(
            type(i) is not int or not -1 <= i < max_index for i in values):
        raise ValueError("The mapping no longer matches the note type.")
    used = [i for i in values if i >= 0]
    if len(set(used)) != len(used):
        raise ValueError("Each source can be assigned only once.")
    return tuple(values)


def apply(col, args):
    plan = plans.get(col, args["ticket"])
    selection = plan.selection
    if plan.choice is not None:
        if not plan.undone and plan.choice == (tuple(args["fields"]), tuple(args["cards"])):
            can_undo = current_undo(col, plan)
            if not can_undo and fingerprint(*contents(col, selection.notes)) == selection.snapshot:
                raise ValueError("The original notes were restored. Reopen Change note type.")
            return Result(OpChanges(), can_undo)
        raise ValueError("This conversion was already applied. Reopen Change note type.")
    info = info_for(col, selection, plan.target_id)
    if (definition(col, info) != plan.definition or
        fingerprint(*contents(col, selection.notes)) != selection.snapshot):
        raise ValueError("The selected notes, cards or note types changed. Reopen Change note type.")
    fields = validate(args["fields"], len(info.new_field_names), len(info.old_field_names))
    cards = validate(args["cards"], len(info.input.new_templates), len(info.old_template_names))
    if (selection.source_id == plan.target_id and fields == tuple(range(len(fields)))
            and cards == tuple(range(len(cards)))):
        raise ValueError("Choose a different note type or change a mapping.")
    request = info.input
    request.note_ids.extend(selection.notes)
    request.new_fields[:] = fields
    request.new_templates[:] = cards
    previous = col.undo_status().last_step
    changes = col.models.change_notetype_of_notes(request)
    plan.choice = fields, cards
    status = col.undo_status()
    plan.undo_step = status.last_step if status.last_step != previous else None
    return Result(changes, current_undo(col, plan))
