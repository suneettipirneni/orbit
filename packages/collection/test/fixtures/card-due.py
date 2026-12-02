"""Take field and due-value readings from the pinned scheduler without a clock tick between them."""
import json
import sys
from contextlib import closing
from pathlib import Path
from time import time

from anki.collection import Collection
test = Path(__file__).resolve().parents[1]
sys.path.extend([str(test), str(test / "oracle")])
from inspector_oracle import card_fields

with closing(Collection(sys.argv[1])) as col:
    home = col.decks.id("Language::日本")
    filtered = col.decks.new_filtered("Practice")
    col.crt -= 100 * 86400
    cases = [
        (0, 0, 15, 0, '{}'), (0, 0, -700, 33, '{"pos":42}'),
        (0, -1, 25, 0, '{"pos":3.0}'), (0, 0, 20, 0, '{"pos":true}'),
        (1, 1, 1700000000, 0, '{}'), (1, 3, 100, 0, ''),
        (2, 2, 1000000000, 0, '{}'), (2, -2, 1000000001, 0, '{}'),
        (2, 2, -500, 93, '{"pos":4294967295}'), (3, 1, -700, 1700001111, '{"pos":0}'),
    ]
    ids = []
    for i,(kind, queue, due, original, data) in enumerate(cases):
        n = col.new_note(col.models.by_name("Basic"))
        n.fields = ["<b>日本</b>" + str(i), '<img src="world.png">[sound:lesson.mp3]']
        n.tags = ["日本", "lessons::intro"]
        col.add_note(n, home)
        cid = n.card_ids()[0]
        col.db.execute("update cards set type=?,queue=?,due=?,odue=?,odid=?,did=?,ivl=?,data=? where id=?",
                       kind,queue,due,original,home if original else 0,filtered if original else home,i,data,cid)
        ids.append(cid)
    # The statistics endpoint writes timestamps into older cards. Record its
    # oracle on a stable second and leave subsequent Node reads read-only.
    while True:
        now = int(time())
        today = col.sched.today
        rows = [[cid, card_fields(col,cid)] for cid in ids]
        if now == int(time()):
            break
    for cid, case in zip(ids, cases):
        col.db.execute("update cards set data=? where id=?", case[4], cid)
    print(json.dumps({"clock":{"today":today,"now":now},"rows":rows,"home":col.decks.name(home)}))
