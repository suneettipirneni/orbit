"""Grade an independent copy using the unmodified Anki scheduler."""
import json
import sys
from importlib.metadata import version
from time import perf_counter_ns
from anki.collection import Collection
from anki.scheduler.v3 import CardAnswer


def snapshot(col, queries):
    return {key: col.db.all(sql) for key, sql in queries.items()}


def exercise(col, case, timings=None):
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
    start = perf_counter_ns()
    col.sched.answer_card(answer)
    grade_ns = perf_counter_ns() - start
    graded = snapshot(col, case["queries"])
    start = perf_counter_ns()
    col.undo()
    undo_ns = perf_counter_ns() - start
    if timings is not None:
        timings["grade"].append(grade_ns / 1_000_000)
        timings["undo"].append(undo_ns / 1_000_000)
    return [graded, snapshot(col, case["queries"])]


def benchmark(col, case):
    # Check both sides of every undo. Returning one verified cycle keeps
    # the comparison independent of Python's JSON formatting and bounds
    # the size of the report sent back to the host.
    reference = exercise(col, case)
    timings = {"grade": [], "undo": []}
    for index in range(case["iterations"]):
        if exercise(col, case, timings) != reference:
            raise ValueError(f"Stock scheduling changed at cycle {index + 1}")
    return {"version": version("anki"), "cycle": reference, **timings}


if __name__ == "__main__":
    collection = Collection(sys.argv[1])
    try:
        case = json.load(sys.stdin)
        result = benchmark(collection, case) if "iterations" in case else exercise(collection, case)
    finally:
        collection.close()
    print(json.dumps(result))
