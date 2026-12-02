"""Track the individual review-log entries committed during an Orbit study session."""
from dataclasses import dataclass, field
from time import monotonic
from uuid import uuid4


@dataclass
class ReviewSession:
    deck_id: int
    token: str = field(default_factory=lambda: uuid4().hex)
    started: float = field(default_factory=monotonic)
    elapsed: float = 0
    # Anki can undo ratings during review. Keep their log IDs and check the live rows.
    steps: dict[int, int] = field(default_factory=dict)

    ended_early: bool = False
    before_rating: int = 0

    def mark_log_position(self, col):
        self.before_rating = col.db.scalar("select coalesce(max(id), 0) from revlog")

    def record_rating(self, reviewer, card, ease):
        col = reviewer.mw.col
        log_id = col.db.scalar("select max(id) from revlog where id>? and cid=? and ease=?",
                               self.before_rating, card.id, ease)
        if log_id is not None:
            self.steps[log_id] = col.undo_status().last_step

    def finish(self):
        self.elapsed += monotonic() - self.started
        self.token = uuid4().hex

    def resume(self):
        self.ended_early = False
        self.started = monotonic()

    def last_undoable(self, col):
        if not self.steps:
            return None
        status = col.undo_status()
        if status.undo != col.tr.actions_answer_card():
            return None
        return next((log_id for log_id, step in reversed(self.steps.items())
                     if step == status.last_step and col.db.scalar("select 1 from revlog where id=?", log_id)), None)

    def graded_rows(self, col):
        ids = list(self.steps)
        for start in range(0, len(ids), 500):
            batch = ids[start:start + 500]
            placeholders = ",".join("?" for _ in batch)
            yield from col.db.all(
                f"select r.cid, r.ease from revlog r join cards c on c.id=r.cid "
                f"where r.ease between 1 and 4 and r.id in ({placeholders})", *batch)

    def card_query(self, col, rating):
        ids = sorted({cid for cid, ease in self.graded_rows(col) if rating is None or rating == ease})
        if not ids:
            raise ValueError("These ratings no longer have any cards to browse.")
        return "cid:" + ",".join(map(str, ids))

    def summary(self, col):
        counts = [0, 0, 0, 0]
        cards = set()
        for card, rating in self.graded_rows(col):
            counts[rating - 1] += 1
            cards.add(card)
        return {"id": self.token, "deck": col.decks.name(self.deck_id), "ratings": counts,
                "uniqueCards": len(cards), "elapsedSeconds": int(self.elapsed),
                "endedEarly": self.ended_early, "canUndo": self.last_undoable(col) is not None}
