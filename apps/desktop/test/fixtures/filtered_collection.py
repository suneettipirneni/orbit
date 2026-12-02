"""Small real cards with distinct review schedules for filtered-deck browser checks."""
from pathlib import Path
import sys
from anki.collection import Collection

def seed(col):
    did = col.decks.add_normal_deck_with_name("Astronomy").id
    for index, (front, back) in enumerate([
        ("What shape is a bound planetary orbit?", "An ellipse"),
        ("What does orbital eccentricity measure?", "Deviation from a circular orbit"),
        ("Where is a planet fastest in its orbit?", "At perihelion"),
        ("What holds the planets in orbit?", "Gravity"),
        ("Which planet has the shortest year?", "Mercury"),
        ("What is the orbital plane of Earth called?", "The ecliptic"),
        ("Which quantity is conserved in a central force field?", "Angular momentum"),
        ("What defines a sidereal year?", "One orbit relative to the fixed stars"),
        ("What does retrograde motion look like?", "A temporary reversal against the stars"),
        ("What does 星 mean?", "Star"),
    ]):
        note = col.new_note(col.models.by_name("Basic"))
        note.fields = [front, back]
        note.tags = ["orbits", "mechanics" if index % 2 else "planets"] if index < 9 else ["vocabulary"]
        col.add_note(note, did if index < 9 else 1)
        card = note.cards()[0]
        card.queue = card.type = 2
        card.due, card.ivl = col.sched.today + index, index * 3 + 2
        col.update_card(card)
    for deck, tag, cards in [
        ("Geography", "landforms", [
            ("How does a fjord form?", "The sea floods a glacial valley."),
            ("What is an oxbow lake?", "A meander cut off from its river."),
            ("Where do alluvial fans form?", "Where a stream leaves a confined valley."),
            ("How does a delta grow?", "Sediment accumulates at a river mouth."),
            ("What does a contour line connect?", "Points at the same elevation."),
            ("What feeds a perennial spring?", "Groundwater flowing to the surface."),
        ]),
        ("Music theory", "harmony", [
            ("Which notes form a C major triad?", "C, E and G"),
            ("How many semitones are in a fifth?", "Seven in a perfect fifth."),
            ("What is the relative minor of G major?", "E minor"),
            ("Which scale degree is the dominant?", "The fifth degree"),
            ("What does a fermata indicate?", "Hold the note or rest longer."),
            ("How is a suspended fourth resolved?", "The fourth typically moves down to the third."),
        ]),
        ("Astronomy", "stars", [
            ("Why does Sirius appear bright?", "Its luminosity and proximity to Earth."),
            ("What is a light-year?", "The distance light travels in one year."),
            ("What gives a red giant its color?", "Its relatively cool surface."),
            ("What powers a main-sequence star?", "Hydrogen fusion in its core."),
            ("Which star is nearest the Sun?", "Proxima Centauri"),
            ("What does stellar parallax measure?", "Apparent displacement as Earth orbits the Sun."),
        ]),
    ]:
        home = col.decks.id(deck)
        for i, (front, back) in enumerate(cards):
            note = col.new_note(col.models.by_name("Basic"))
            note.fields = [front, back]
            note.tags = [tag, "fundamentals"] if i % 3 == 0 else [tag]
            col.add_note(note, home)
            if i % 3:
                card = note.cards()[0]
                card.queue = card.type = 2
                card.due, card.ivl = col.sched.today + i, i * 4
                col.update_card(card)
    col.set_config("savedFilters", {"Astronomy review":"deck:Astronomy tag:orbits"})


def study_history(col):
    from anki.utils import int_time
    reviewed = list(col.find_cards("is:review"))
    last_review = {}
    end = min(int_time(), col.sched.day_cutoff - 1)
    for age, total in enumerate([16, 11, 18, 12, 9, 15, 6]):
        for position in range(total):
            cid = reviewed[(age * 3 + position) % len(reviewed)]
            seconds = 9 + (position * 7 + age) % 24
            stamp = (end - age * 86400 - (position + 1) * 53) * 1000
            card = col.get_card(cid)
            rating = [3, 3, 4, 3, 2][position % 5]
            col.db.execute("insert into revlog values (?, ?, -1, ?, ?, ?, 2500, ?, 1)", stamp, cid, rating, card.ivl, max(1, card.ivl - 2), seconds * 1000)
            last_review[cid] = max(last_review.get(cid, 0), stamp // 1000)
            card.reps += 1
            col.update_card(card)
    # Match Anki's saved scheduling data, including zero for cards with no review.
    for cid in col.find_cards(""):
        card = col.get_card(cid)
        card.last_review_time = last_review.get(cid, 0)
        col.update_card(card)


if __name__ == "__main__":
    path = Path(sys.argv[1])
    assert not path.exists()
    col = Collection(str(path))
    try:
        seed(col)
        if "--study-history" in sys.argv[2:]:
            study_history(col)
    finally:
        col.close()
