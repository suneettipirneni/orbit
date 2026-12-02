"""Collection fixtures compared between two independent Orbit clients."""
from pathlib import Path

import aqt
from anki.cards import Card
from anki.scheduler_pb2 import CardAnswer


def add_note(front, back, did):
    col = aqt.mw.col
    note = col.new_note(col.models.by_name("Basic"))
    note.fields = [front, back]
    col.add_note(note, did)
    return note


def seed():
    col = aqt.mw.col
    did = col.decks.add_normal_deck_with_name("Astronomy").id
    note = add_note("Which planet has prominent rings?", 'Saturn <img src="rings.svg">', did)
    media = b'<svg xmlns="http://www.w3.org/2000/svg"><ellipse rx="7" ry="3"/></svg>'
    col.media.write_data("rings.svg", media)
    col.decks.select(did)
    queued = col.sched.get_queued_cards().cards[0]
    card = Card(col, backend_card=queued.card)
    card.start_timer()
    col.sched.answer_card(col.sched.build_answer(card=card, states=queued.states, rating=CardAnswer.EASY))
    temporary = add_note("Temporary observation", "A note to remove on the second client", did)
    return {
        "deck": did, "note": note.id, "card": card.id, "obsolete": temporary.id, "media": media.hex(),
        "schedule": schedule(col, card.id),
        "review": col.db.all("select id,cid,ease,ivl from revlog order by id"),
    }


def schedule(col, cid):
    return list(col.db.first("select did,type,queue,due,ivl,reps from cards where id=?", cid))


def check_shared(data):
    col = aqt.mw.col
    assert schedule(col, data["card"]) == data["schedule"]
    assert [list(r) for r in col.db.all("select id,cid,ease,ivl from revlog order by id")] == data["review"]
    assert (Path(col.media.dir()) / "rings.svg").read_bytes().hex() == data["media"]
    assert col.decks.name(data["deck"]) == "Astronomy"
