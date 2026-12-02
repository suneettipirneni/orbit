"""Run Anki scheduler operations against the open collection without starting a Qt reviewer."""
from hashlib import sha256
from anki.cards import Card
from aqt import gui_hooks
from aqt.operations import QueryOp, on_op_finished


def select_deck(col, args):
    did = args.get("deckId", col.decks.selected())
    if not col.decks.get(did, default=False):
        raise ValueError("This deck no longer exists.")
    if col.get_config("cardStateCustomizer"):
        raise ValueError("This collection uses a custom JavaScript scheduler. Open File → Anki Workspace to study it.")
    if col.decks.selected() != did:
        col.decks.select(did)
    col.startTimebox()
    return {"id": did, "name": col.decks.name(did)}


def queue(col, did):
    if col.decks.selected() != did:
        raise ValueError("The selected deck changed. Reopen Study deck.")
    output = col.sched.get_queued_cards()
    top = output.cards[0] if output.cards else None
    return output, top


def turn(top):
    return sha256(top.card.SerializeToString() + top.states.current.SerializeToString()).hexdigest()


def read_card(col, args):
    output, top = queue(col, args["deckId"])
    if not top:
        return None
    card = Card(col, backend_card=top.card)
    return dict(cardId=card.id, turn=turn(top), deck=col.decks.name(card.current_deck_id()),
                counts=[output.new_count, output.learning_count, output.review_count],
                intervals=list(col.sched.describe_next_states(top.states)), showCounts=bool(col.conf["dueCounts"]),
                showIntervals=bool(col.conf["estTimes"]))


def grade(col, args):
    _, top = queue(col, args["deckId"])
    if not top or top.card.id != args["cardId"] or turn(top) != args["turn"]:
        raise ValueError("The current card changed. Reveal the current answer before rating it.")
    if col.get_config("cardStateCustomizer"):
        raise ValueError("The collection's custom scheduler has changed. Reopen Study deck.")
    card = Card(col, backend_card=top.card)
    card.start_timer()
    top.states.current.custom_data = top.card.custom_data
    answer = col.sched.build_answer(card=card, states=top.states, rating=args["rating"] - 1)
    answer.milliseconds_taken = min(args["elapsedMs"], 2**32 - 1)
    before = col.db.scalar("select coalesce(max(id),0) from revlog")
    changes = col.sched.answer_card(answer)
    log = col.db.scalar("select max(id) from revlog where id>? and cid=? and ease=?", before, card.id, args["rating"])
    receipt = dict(id=log, cardId=card.id, rating=args["rating"], step=col.undo_status().last_step) if log else None
    return changes, receipt


def can_undo(col, entry):
    status = col.undo_status()
    return bool(entry and status.last_step == entry["step"] and status.undo == col.tr.actions_answer_card()
                and col.db.scalar("select 1 from revlog where id=? and cid=?", entry["id"], entry["cardId"]))


def read_log(col, args):
    entries = args["entries"]
    live = []
    for start in range(0, len(entries), 500):
        batch = entries[start:start + 500]
        marks = ",".join("?" for _ in batch)
        ids = set(col.db.list(f"select r.id from revlog r join cards c on c.id=r.cid where r.id in ({marks})",
                              *[entry["id"] for entry in batch]))
        live.extend(entry for entry in batch if entry["id"] in ids)
    return dict(entries=live, canUndo=can_undo(col, live[-1] if live else None))


def undo(col, args):
    if not can_undo(col, args["entry"]):
        raise ValueError("Another collection change now comes after this rating.")
    return col.undo(), None


def dispatch_scheduler(mw, command, args, reply):
    op = {"schedulerDeck": select_deck, "schedulerQueue": read_card, "schedulerGrade": grade,
          "schedulerLog": read_log, "schedulerUndo": undo}.get(command)
    if not op:
        return False

    def done(result):
        if command in ("schedulerGrade", "schedulerUndo"):
            changes, result = result
            if command == "schedulerUndo":
                gui_hooks.state_did_undo(changes)
            on_op_finished(mw, changes, None)
        reply(result)

    QueryOp(parent=mw, op=lambda col: op(col, args), success=done).failure(lambda error: reply(error=error)).run_in_background()
    return True
