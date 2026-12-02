"""Apply browser scheduling commands against the previewed cards using Anki's scheduler."""
from dataclasses import dataclass
from hashlib import sha256
from operation_tickets import OperationTickets, current_undo

from anki.errors import InvalidInput
from anki.collection import Config, OpChanges
from anki.scheduler.base import ScheduleCardsAsNew
from anki.scheduler.v3 import CardAnswer
from anki.utils import ids2str

tickets = OperationTickets("Scheduling")
browser = ScheduleCardsAsNew.Context.BROWSER
ratings = {"Again": CardAnswer.AGAIN, "Hard": CardAnswer.HARD, "Good": CardAnswer.GOOD, "Easy": CardAnswer.EASY}


@dataclass
class Selection:
    ids: list
    snapshot: bytes
    applied: dict | None = None
    count: int = 0
    undo_step: int | None = None
    undone: bool = False


@dataclass
class Result:
    changes: OpChanges
    count: int
    can_undo: bool


def rows_for(col, ids):
    rows = col.db.all(f"select id,type,odid,queue,due,ivl,reps,lapses,did,odue,left,factor,data from cards "
                      f"where id in {ids2str(ids)} order by id")
    if len(rows) != len(ids):
        raise ValueError("Some selected cards no longer exist. Select the cards again.")
    return rows


def digest(rows):
    return sha256(repr(rows).encode()).digest()


def scope(col, card_ids):
    if not card_ids or any(type(i) is not int or i <= 0 for i in card_ids):
        raise ValueError("Select cards to schedule.")
    ids = list(dict.fromkeys(card_ids))
    rows = rows_for(col, ids)
    states = [0, 0, 0, 0]
    for row in rows:
        states[row[1]] += 1
    top, bottom = col.db.first("select min(due), max(due) from cards where type=0 and odid=0")
    prefs = col.sched.schedule_cards_as_new_defaults(browser)
    position = col.sched.reposition_defaults()
    ticket = tickets.issue(col, Selection(ids, digest(rows)))
    return {"ticket": ticket, "states": states, "eligible": sum(r[1] == 0 and not r[2] for r in rows),
            "top": max(top or 0, 0), "bottom": bottom or 0, "random": position.random, "shift": position.shift,
            "days": col.get_config_string(Config.String.SET_DUE_BROWSER),
            "restorePosition": prefs.restore_position, "resetCounts": prefs.reset_counts}


def apply_schedule(col, ticket, change):
    batch = tickets.get(col, ticket)
    if batch.applied is not None:
        if batch.applied != change or batch.undone:
            raise ValueError("This scheduling action was already applied. Reopen Scheduling.")
        return Result(OpChanges(), batch.count, current_undo(col, batch))
    rows = rows_for(col, batch.ids)
    if digest(rows) != batch.snapshot:
        raise ValueError("The selected schedules changed. Reopen Scheduling to review them.")
    before = col.undo_status().last_step
    ids = batch.ids
    count = len(ids)
    action = change["action"]
    if action == "due":
        try:
            changes = col.sched.set_due_date(ids, change["days"].strip(), Config.String.SET_DUE_BROWSER)
        except InvalidInput as exc:
            raise ValueError("Enter a day offset or range, such as 0, 7! or 3-7.") from exc
    elif action == "reset":
        changes = col.sched.schedule_cards_as_new(ids, restore_position=change["restorePosition"],
                                                   reset_counts=change["resetCounts"], context=browser)
    elif action == "reposition":
        eligible = {r[0] for r in rows if r[1] == 0 and not r[2]}
        if not eligible:
            raise ValueError("Select a new card outside a filtered deck to reposition.")
        result = col.sched.reposition_new_cards([i for i in ids if i in eligible], change["start"], change["step"],
                                                change["random"], change["shift"])
        changes, count = result.changes, result.count
    elif action == "grade" and change["rating"] in ratings:
        changes = col._backend.grade_now(card_ids=ids, rating=ratings[change["rating"]])
    else:
        raise ValueError("Choose a scheduling action.")
    after = col.undo_status()
    batch.applied, batch.count = change, count
    batch.undo_step = after.last_step if after.undo and before != after.last_step else None
    return Result(changes, count, batch.undo_step is not None)


def undo_schedule(col, ticket):
    return tickets.undo(col, ticket)
