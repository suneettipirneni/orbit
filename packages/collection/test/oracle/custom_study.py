"""Use the active collection's scheduler for daily limits and custom study sessions."""
from dataclasses import dataclass

from anki.collection import OpChanges
from anki.consts import DYN_MAX_SIZE
from anki.scheduler import CustomStudyRequest
from anki.utils import ids2str
from operation_tickets import OperationTickets, current_undo

tickets = OperationTickets("Custom study")
LIMITS = {"newLimit": "new_limit_delta", "reviewLimit": "review_limit_delta"}
DAYS = {"forgotten": "forgot_days", "ahead": "review_ahead_days", "preview": "preview_days"}
KINDS = {"new": CustomStudyRequest.Cram.CRAM_KIND_NEW, "due": CustomStudyRequest.Cram.CRAM_KIND_DUE,
         "review": CustomStudyRequest.Cram.CRAM_KIND_REVIEW, "all": CustomStudyRequest.Cram.CRAM_KIND_ALL}


@dataclass
class Session:
    deck_id: int
    path: str
    day: int
    tags: set[str]
    existing_session: int | None
    choice: bytes | None = None
    result: dict | None = None
    undo_step: int | None = None
    undone: bool = False


@dataclass
class Result:
    changes: OpChanges
    value: dict


def tag_choices(col, deck_id, defaults, existing):
    tags = {tag.name: {"name": tag.name, "include": tag.include, "exclude": tag.exclude}
            for tag in defaults.tags}
    if existing:
        # Anki gathers defaults from the current deck, but rebuild returns the previous
        # session's cards home before searching. Offer those cards' tags as well.
        homes = [deck_id, *(did for _, did in col.decks.children(deck_id))]
        tag_sets = col.db.list(
            f"select distinct n.tags from cards c join notes n on n.id=c.nid where c.did=? and c.odid in {ids2str(homes)}",
            existing)
        included = set(col.get_config(f"_deck_{deck_id}_customStudyIncludeTags", []))
        excluded = set(col.get_config(f"_deck_{deck_id}_customStudyExcludeTags", []))
        for tag_set in tag_sets:
            for tag in col.tags.split(tag_set):
                tags.setdefault(tag, {"name": tag, "include": tag in included, "exclude": tag in excluded})
    return sorted(tags.values(), key=lambda t: t["name"].casefold())


def options(col, deck_id):
    deck = col.decks.get(deck_id, default=False)
    if not deck or deck["dyn"]:
        raise ValueError("Choose a regular deck for custom study.")
    defaults = col.sched.custom_study_defaults(deck_id)
    session_name = col.tr.custom_study_custom_study_session()
    existing = col.decks.id_for_name(session_name)
    tags = tag_choices(col, deck_id, defaults, existing)
    return {
        "ticket": tickets.issue(col, Session(deck_id, deck["name"], col.sched.today, {t["name"] for t in tags}, existing)),
        "path": deck["name"], "total": col.decks.card_count(deck_id, True),
        "sessionName": session_name, "existingSession": bool(existing and col.decks.get(existing)["dyn"]),
        "newLimit": defaults.extend_new, "reviewLimit": defaults.extend_review,
        "newCards": [defaults.available_new, defaults.available_new_in_children],
        "reviewCards": [defaults.available_review, defaults.available_review_in_children],
        "tags": tags,
    }


def make_request(session, args):
    mode, amount = args["mode"], args["amount"]
    minimum = -DYN_MAX_SIZE if mode in LIMITS else 1
    maximum = 30 if mode == "forgotten" else DYN_MAX_SIZE
    if type(amount) is not int or not minimum <= amount <= maximum:
        raise ValueError(f"Enter a whole number from {minimum} to {maximum}.")
    req = CustomStudyRequest(deck_id=session.deck_id)
    if mode in LIMITS:
        setattr(req, LIMITS[mode], amount)
    elif mode in DAYS:
        setattr(req, DAYS[mode], amount)
    elif mode == "cram" and args["kind"] in KINDS:
        inc, exc = set(args["include"]), set(args["exclude"])
        if inc & exc or not (inc | exc) <= session.tags:
            raise ValueError("Choose an available tag once.")
        req.cram.kind = KINDS[args["kind"]]
        req.cram.card_limit = amount
        req.cram.tags_to_include.extend(sorted(inc))
        req.cram.tags_to_exclude.extend(sorted(exc))
    else:
        raise ValueError("Choose a custom study mode.")
    return req


def apply(col, args):
    session = tickets.get(col, args["ticket"])
    req = make_request(session, args)
    choice = req.SerializeToString()
    if session.choice is not None:
        if session.undone or session.choice != choice:
            raise ValueError("Reopen Custom study to make another change.")
        return Result(OpChanges(), {**session.result, "canUndo": current_undo(col, session)})
    deck = col.decks.get(session.deck_id, default=False)
    if not deck or deck["dyn"] or deck["name"] != session.path or col.sched.today != session.day:
        raise ValueError("The source deck or study day changed. Reopen Custom study.")
    if args["mode"] not in LIMITS:
        session_name = col.tr.custom_study_custom_study_session()
        if col.decks.id_for_name(session_name) != session.existing_session:
            raise ValueError("The custom study session changed. Reopen Custom study.")
    previous = col.undo_status().last_step
    changes = col.sched.custom_study(req)
    deck_id = session.deck_id if args["mode"] in LIMITS else col.decks.selected()
    session.choice = choice
    session.result = {"deckId": deck_id, "path": col.decks.name(deck_id), "cards": col.decks.card_count(deck_id, True)}
    step = col.undo_status().last_step
    session.undo_step = step if previous != step else None
    return Result(changes, {**session.result, "canUndo": current_undo(col, session)})
