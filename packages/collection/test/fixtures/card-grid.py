"""Capture cells and sort orders directly from the stock Anki browser."""
from contextlib import closing
import json
import sys
from anki.collection import Collection
from pathlib import Path
from unittest.mock import patch
from time import time

tests = Path(__file__).resolve().parents[1]
sys.path.extend([str(tests), str(tests / "oracle")])
from browser_oracle import browse_cards
from card_browser import card_grid_source

with closing(Collection(sys.argv[1])) as col:
    model = col.models.by_name("Basic")
    model["tmpls"][0]["bqfmt"] = "Prompt · {{Front}}"
    model["tmpls"][0]["bafmt"] = "Reply · {{FrontSide}}<hr>{{Back}}"
    model["sortf"] = 1
    col.models.update_dict(model)
    examples = []
    for index in range(52):
        note = col.new_note(model)
        note.fields = [f"Question {index}", f"<b>土 {52-index}</b><br>音 [sound:rain.mp3]"]
        col.add_note(note, 1)
        cid = note.cards()[0].id
        if index == 0:
            col.db.execute("update cards set id=? where id=?", cid + 864000000, cid)
            cid += 864000000
        if index % 3:
            data = json.dumps(dict(pos=index + 1, d=6.3, s=0.2, lrt=1700000000)) if index % 2 else "{}"
            col.db.execute("update cards set type=2,queue=2,factor=?,ivl=4,due=?,data=? where id=?",
                           2300 + index, col.sched.today - index, data, cid)
        col.db.execute("update cards set mod=? where id=?", 1700000000 + index*3600, cid)
        col.db.execute("update notes set mod=? where id=?", 1701000000 - index*3600, note.id)
        if index < 4:
            examples.append(cid)
    deck = col.sched.get_or_create_filtered_deck(0)
    deck.name = "Filtered example"
    deck.config.search_terms[0].search = f"cid:{examples[0]}"
    col.sched.add_or_update_filtered_deck(deck)

    # Record the public rows with exactly the scheduler clock used for comparing due dates.
    query = "cid:" + ",".join(map(str, examples))
    with patch.object(col._backend, "card_stats", side_effect=AssertionError("unexpected statistics read")):
        lazy = card_grid_source(col, query, "all", 0, includeRetrievability=False)
        assert all(row["retrievability"] is None for row in lazy["rows"])
    while True:
        now = int(time())
        reference = browse_cards(col, query, "all", 0, includeAnswer=True)
        if now == int(time()):
            break
    clock = {"today":col.sched.today, "now":now}

    columns = ["answer", "noteFld", "noteCrt", "noteMod", "cardMod", "cardEase",
               "originalPosition", "difficulty", "stability", "retrievability"]
    col._backend.set_active_browser_columns(columns)
    cells = {cid: dict(zip(columns, [cell.text for cell in col._backend.browser_row_for_id(cid).cells]))
             for cid in examples}
    orders = {key: {direction: list(col.find_cards("", order=col.get_browser_column(key),
                                                   reverse=(direction == "desc")))
                    for direction in ("asc", "desc")} for key in columns if key != "answer"}
    print(json.dumps(dict(cells=cells, orders=orders, clock=clock, reference=reference)))
