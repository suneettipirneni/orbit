"""Generate card export bytes with the pinned Anki engine for Node differential tests."""
import gzip
import json
from pathlib import Path
import sys
import sqlite3

from anki._backend import RustBackend
from anki.collection import CardIdsLimit, Collection, DeckIdLimit, NoteIdsLimit
from anki.notetypes_pb2 import Notetype

folder = Path(sys.argv[1])
fixtures = Path(__file__).parent / "note-text"
cases = []

def record(label, limit=None, html=False, **scope):
    path = folder / (label + ".expected")
    count = col.export_card_csv(out_path=str(path), with_html=html, limit=limit)
    cases.append(dict(label=label, snapshot=snapshot, count=count, include=["html"] if html else [], **scope))

for source in ["collection", "historical"]:
    original = gzip.decompress((fixtures / (source + ".sqlite.gz")).read_bytes())
    snapshot = source + ".anki2"
    (folder / snapshot).write_bytes(original)
    owner = folder / ("native-" + source + ".anki2")
    owner.write_bytes(original)
    col = Collection(str(owner), backend=RustBackend(langs=["de"]))
    try:
        record(source + "-html", html=True)
        record(source + "-plain")
        if source == "historical":
            continue
        nid = col.db.scalar("select id from notes where guid='rev#id'")
        ids = col.db.list("select id from cards where nid=? order by ord", nid)
        child = col.db.scalar("select did from cards where id=?", ids[0])
        parent = col.decks.id("Study (A)")
        record("parent", DeckIdLimit(parent), deckId=parent)
        record("child", DeckIdLimit(child), deckId=child)
        record("empty", DeckIdLimit(1), deckId=1)
        record("reverse", CardIdsLimit([ids[1]]), html=True, selection={"mode":"cards","ids":[ids[1],ids[1]]})
        record("siblings", NoteIdsLimit([nid]), selection={"mode":"notes","ids":[nid]})
        # Filtered cards render with the original deck, and export scope uses their current deck.
        extended_id = 9_007_199_254_740_993
        col.db.execute("update cards set id=?, odid=did, did=1, flags=5 where id=?", extended_id, ids[0])
        ids[0] = extended_id
        model_id = col.db.scalar("select mid from notes where id=?", nid)

        def change_template(front, back=None):
            global col
            col.close()
            db = sqlite3.connect(owner)
            try:
                db.create_collation("unicase", lambda a,b: (a.casefold()>b.casefold())-(a.casefold()<b.casefold()))
                row = db.execute("select config from templates where ntid=? and ord=0",(model_id,)).fetchone()
                config = Notetype.Template.Config.FromString(row[0])
                config.q_format = front
                if back is not None:
                    config.a_format = back
                db.execute("update templates set config=? where ntid=? and ord=0",(config.SerializeToString(),model_id))
                db.commit()
            finally:
                db.close()
                col = Collection(str(owner),backend=RustBackend(langs=["de"]))

        change_template("{{Deck}} | {{Subdeck}} | {{CardFlag}} | {{CardID}} | {{Tags}} | {{Front}}",
                        "{{FrontSide}}<hr id=answer>discard<hr id=answer>\n{{Back}}")
        snapshot = "filtered.anki2"
        col.db.execute("vacuum into ?", str(folder / snapshot))
        record("home-deck", DeckIdLimit(1), html=True, deckId=1)
        record("home-excluded", DeckIdLimit(child), deckId=child)
        # Preserve the existing card while clearing the front to exercise the localized blank warning.
        col.db.execute("update notes set flds=char(31) where id=?",nid)
        change_template("{{Front}}")
        snapshot = "blank.anki2"
        col.db.execute("vacuum into ?",str(folder / snapshot))
        record("localized-blank", DeckIdLimit(1),html=True,deckId=1)
        change_template("{{Front}}{{Missing}}")
        snapshot = "invalid.anki2"
        col.db.execute("vacuum into ?", str(folder / snapshot))
        try:
            record("invalid-template",CardIdsLimit([ids[0]]))
        except Exception as error:
            (folder / "invalid-error").write_text(str(error))
        else:
            raise AssertionError("Anki should reject this template")
    finally:
        col.close()
(folder / "cases.json").write_text(json.dumps(cases))
