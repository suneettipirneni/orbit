"""Grade an independent copy using the unmodified Anki scheduler."""
import json
import sys
from anki.collection import Collection
from anki.scheduler.v3 import CardAnswer


def snapshot(col, queries):
    return {key: col.db.all(sql) for key, sql in queries.items()}


def exercise(col, case):
    # Only the tap, its time and the reading duration come from the
    # device. Derive all scheduling states again from the original seed.
    top = col.sched.get_queued_cards().cards[0]
    states = top.states
    states.current.custom_data = top.card.custom_data
    if case["scenario"] == "custom":
        # Model the fixture's explicit rule directly on Anki's protobuf.
        # Never import the Orbit transform or evaluate a collection script.
        states.easy.normal.review.scheduled_days = 17
        states.easy.custom_data = '{"interval":17,"source":"golden"}'
    choice = CardAnswer.AGAIN if case["scenario"] == "rollover" else CardAnswer.EASY
    card = col.get_card(top.card.id)
    card.start_timer()
    answer = col.sched.build_answer(card=card, states=states, rating=choice)
    answer.answered_at_millis = case["stamp"]
    answer.milliseconds_taken = case["elapsed"]
    col.sched.answer_card(answer)
    graded = snapshot(col, case["queries"])
    col.undo()
    return [graded, snapshot(col, case["queries"])]


if __name__ == "__main__":
    collection = Collection(sys.argv[1])
    try:
        result = exercise(collection, json.load(sys.stdin))
    finally:
        collection.close()
    print(json.dumps(result))
