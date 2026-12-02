"""Aggregate real answers by Anki study day and reuse the scheduler's retention and forecast."""
from datetime import datetime, timedelta
from anki.utils import ids2str

PERIODS = {7: "week", 30: "month", 365: "year"}
DAY_MS = 86400000


def deck_scope(col, deckId):
    search, scope = "", ""
    if deckId is not None:
        if not col.decks.get(deckId, default=False):
            raise ValueError("This deck no longer exists.")
        ids = col.decks.deck_and_child_ids(deckId)
        search = " OR ".join(f"did:{did}" for did in ids)
        deck_ids = ids2str(ids)
        scope = f"and cid in (select id from cards where did in {deck_ids} or odid in {deck_ids})"

    return search, scope


GRADED = "ease between 1 and 4 and type between 0 and 3"


def statistics_cards(col, startMs, endMs, deckId=None, rating=None):
    search, scope = deck_scope(col, deckId)
    args = [startMs, endMs]
    if rating is not None:
        scope += " and ease = ?"
        args.append(rating)
    ids = col.db.list(
        f"""select distinct cid from revlog where id >= ? and id < ? and {GRADED} {scope}
            and exists (select 1 from cards where cards.id = revlog.cid) order by cid""", *args)
    # Prefer an editable Anki search when it represents precisely these live cards.
    # Old report windows and non-grading log types can differ from a relative search.
    cutoff = col.sched.day_cutoff * 1000
    age, offset = divmod(cutoff - endMs, DAY_MS)
    days, remainder = divmod(endMs - startMs, DAY_MS)
    if age >= 0 and not offset and not remainder and (days == 1 or age == 0):
        term = f"prop:rated={-age}" if days == 1 else f"rated:{days}"
        if rating is not None:
            term += f":{rating}"
        query = col.build_search_string(search, term) if search else term
        if set(col.find_cards(query)) == set(ids):
            return query
    return "cid:" + (",".join(map(str, ids)) or "0")


def study_statistics(col, days, deckId=None):
    period = PERIODS[days]
    search, scope = deck_scope(col, deckId)
    cutoff = col.sched.day_cutoff
    today = datetime.fromtimestamp(cutoff).date() - timedelta(days=1)
    history = [{"date": (today - timedelta(days=i)).isoformat(), "startMs": cutoff*1000 - (i+1)*DAY_MS,
                "answers": [0]*4,
                "milliseconds": [0]*4} for i in reversed(range(days))]
    phases = [0]*4
    for ago, rating, phase, count, millis in col.db.all(
        f"""select cast((? - id - 1) / {DAY_MS} as integer), ease, type, count(*), sum(time)
            from revlog where id >= ? and id < ? and {GRADED} {scope} group by 1, ease, type""",
        cutoff*1000, cutoff*1000 - days*DAY_MS, cutoff*1000
    ):
        day = history[days-1-ago]
        day["answers"][rating-1] += count
        day["milliseconds"][rating-1] += millis
        phases[phase] += count

    graphs = col._backend.graphs(search=search, days=days)
    retention = getattr(graphs.true_retention, period)
    return {"history": history, "learn": phases[0], "relearn": phases[2],
            "added": sum(count for ago, count in graphs.added.added.items() if -days < ago <= 0),
            "retention": {"young": [retention.young_passed, retention.young_failed],
                          "mature": [retention.mature_passed, retention.mature_failed]},
            "forecast": [graphs.future_due.future_due.get(i, 0) for i in range(30)],
            "scopeQuery": search}
