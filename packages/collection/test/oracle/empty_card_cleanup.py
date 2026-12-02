"""Bind empty-card cleanup to the report the user reviewed in this collection."""
from collections import Counter
from dataclasses import dataclass

from anki.collection import OpChanges

from card_browser import template_name
from note_snapshot import contents, fingerprint
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("empty-card cleanup")


@dataclass
class Plan:
    snapshot: bytes
    undo_step: int | None = None
    undone: bool = False
    keep_notes: bool | None = None
    cards: int = 0
    notes: int = 0


def scan(col):
    groups = {r.note_id: (tuple(r.card_ids), r.will_delete_note) for r in col.get_empty_cards().notes}
    notes, cards = contents(col, list(groups)) if groups else ([], [])
    signature = fingerprint(sorted(groups.items()), fingerprint(notes, cards))
    return groups, notes, cards, signature


def preview(col):
    groups, notes, cards, signature = scan(col)
    if not groups:
        return {"rows": [], "ticket": None}
    ordinals = {row[0]: row[3] for row in cards}
    counts = Counter(row[1] for row in cards)
    rows = []
    for nid, _, mid, _, fields, sort_field in notes:
        ids, all_empty = groups[nid]
        model = col.models.get(mid)
        title = str(sort_field or "")
        if not title:
            for field in fields.split("\x1f"):
                title = col._backend.html_to_text_line(text=field, preserve_media_filenames=True)
                if title.strip():
                    break
        rows.append({"noteId": nid, "title": title[:250], "cards": list(ids), "allEmpty": all_empty,
                     "templates": [template_name(model, ordinals[cid]) for cid in ids],
                     "noteType": model["name"], "totalCards": counts[nid]})
    return {"rows": rows, "ticket": tickets.issue(col, Plan(signature))}


def remove(col, ticket, keep_notes):
    plan = tickets.get(col, ticket)
    changes = OpChanges()
    if plan.undone or (plan.keep_notes is not None and plan.keep_notes != keep_notes):
        raise ValueError("Run the empty-card check again.")
    if plan.keep_notes is None:
        groups, _, _, signature = scan(col)
        if signature != plan.snapshot:
            raise ValueError("The empty cards or their notes changed. Run the check again.")
        ids = [cid for cards, all_empty in groups.values()
               for cid in (cards[1:] if all_empty and keep_notes else cards)]
        if ids:
            changes = col.remove_cards_and_orphaned_notes(ids).changes
            plan.undo_step = col.undo_status().last_step
        plan.keep_notes = keep_notes
        plan.cards = len(ids)
        plan.notes = 0 if keep_notes else sum(all_empty for _, all_empty in groups.values())
    return changes, {"cards": plan.cards, "notes": plan.notes,
                     "canUndo": plan.undo_step is not None and current_undo(col, plan)}
