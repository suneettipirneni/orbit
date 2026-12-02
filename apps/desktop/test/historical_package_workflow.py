"""Import upstream 2.1.49 test decks through the workspace package preview."""
from pathlib import Path

import aqt
from anki.cards import Card
from anki.scheduler_pb2 import CardAnswer
from astronomy_fixture import schedule
from import_workflow import choose_import
from qt_workflow import button
from transfer_dialogs import prompt


def import_historical(name, complete):
    fixtures = Path(__file__).resolve().parents[3] / "packages/anki-renderer/test/fixtures/anki-2.1.49"
    yield from choose_import(fixtures, name)
    yield button("Import", prompt)
    yield complete
    yield button("Close", prompt)


def update_shared_deck():
    col = aqt.mw.col
    yield from import_historical("update1.apkg", lambda: col.note_count() == 1)
    note_id, = col.find_notes("hello")
    note = col.get_note(note_id)
    assert note.guid == "cU1%zNUzk1" and note.fields == ["hello", "world"]
    card_id, = note.card_ids()
    col.decks.select(col.get_card(card_id).did)
    queued, = col.sched.get_queued_cards().cards
    card = Card(col, backend_card=queued.card)
    assert card.id == card_id
    card.start_timer()
    col.sched.answer_card(col.sched.build_answer(card=card, states=queued.states, rating=CardAnswer.EASY))
    progress = schedule(col, card_id)
    def reviews():
        return col.db.all("select * from revlog where cid=? order by id", card_id)
    history = reviews()
    assert len(history) == 1

    yield from import_historical("update2.apkg", lambda: col.get_note(note_id).fields == ["goodbye", "world"])
    updated = col.get_note(note_id)
    assert col.note_count() == 1 and updated.guid == note.guid
    assert updated.card_ids() == [card_id]
    assert schedule(col, card_id) == progress and reviews() == history

    yield from import_historical("media.apkg", lambda: col.note_count() == 2)
    media = Path(col.media.dir()) / "foo.wav"
    assert media.read_bytes() == b"abc\n"
    audio_note, = col.find_notes("foo.wav")
    audio_card, = col.get_note(audio_note).cards()
    assert [tag.filename for tag in audio_card.question_av_tags()] == [media.name]
    print("Verified historical deck update, existing scheduling and review, and legacy audio references.", flush=True)
