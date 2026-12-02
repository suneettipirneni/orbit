"""Shared collection operations. The caller owns the active Anki collection."""

from time import time

from anki.collection import Collection
from saved_searches import saved_searches


def study_clock(col):
    timing = col.sched._timing_today()
    now = int(time())
    if now >= timing.next_day_at:
        timing = col.sched._timing_today()
    return {"today": timing.days_elapsed, "now": now}


def library(col: Collection, profile: str) -> dict:
    decks = []

    def visit(nodes, parent_id=None, depth=0):
        for node in nodes:
            decks.append({
                "id": node.deck_id, "name": node.name, "depth": depth,
                "parentId": parent_id, "new": node.new_count,
                "learning": node.learn_count, "review": node.review_count,
                "total": node.total_including_children, "filtered": node.filtered,
            })
            visit(node.children, node.deck_id, depth + 1)

    visit(col.sched.deck_due_tree().children)
    # The scheduler's study day ends at the profile's configured rollover hour.
    from datetime import datetime, timedelta
    cutoff = datetime.fromtimestamp(col.sched.day_cutoff)
    start_ms = int((cutoff - timedelta(days=1)).timestamp()) * 1000
    reviews, milliseconds = col.db.first(
        "select count(*), coalesce(sum(time), 0) from revlog where id >= ? and ease > 0",
        start_ms,
    )
    return {"profile": profile, "savedSearches": saved_searches(col), "flagLabels": col.get_config("flagLabels", {}), "pinnedDecks": col.get_config("orbitPinnedDecks", []), "decks": decks, "reviewed": reviews,
            "reviewMinutes": round(milliseconds / 60000)}


def pin_deck(col, deck_id, pinned):
    if not col.decks.get(deck_id, default=False):
        raise ValueError("This deck no longer exists.")
    ids = [i for i in col.get_config("orbitPinnedDecks", []) if i != deck_id]
    if pinned:
        ids.append(deck_id)
    return col.set_config("orbitPinnedDecks", ids)


def create_deck(col: Collection, name: str):
    if not isinstance(name, str) or not name.strip() or len(name) > 256:
        raise ValueError("Enter a deck name between 1 and 256 characters.")
    name = name.strip()
    if any(not part.strip() for part in name.split("::")):
        raise ValueError("Each part of a subdeck name needs a name.")
    if col.decks.by_name(name):
        raise ValueError("A deck with that name already exists.")
    return col.decks.add_normal_deck_with_name(name)
