"""Record expected browser details and duplicate searches with the installed Anki backend."""
import json
import sys
from pathlib import Path
from anki.collection import Collection
from anki.config_pb2 import ConfigKey

test = Path(__file__).resolve().parents[1]
sys.path.extend([str(test), str(test / "oracle")])
from inspector_oracle import editor_duplicates, note_details

col = Collection(sys.argv[1])
try:
    col.set_config_bool(ConfigKey.Bool.NORMALIZE_NOTE_TEXT, sys.argv[2] == "normalized")
    basic = col.models.by_name("Basic")
    reverse = col.models.by_name("Basic (and reversed card)")
    home = col.decks.id("日本::海")
    sub = col.decks.id("Science::Café")
    filtered = col.decks.new_filtered("Today")
    question = '<div>Cafe\u0301<img alt="a>b" src="wave&amp;sky.png"></div>'
    answer = '<script>abc</script><!--hide--><object data="path.ext">[sound:test.mp3] &#9733;'
    def note(model, front, back, deck):
        n = col.new_note(model)
        n.fields = [front, back]
        n.tags = ["日本::海", "marked"]
        col.add_note(n, deck)
        return n
    first = note(reverse, question, answer, home)
    second = note(reverse, question, "Second", sub)
    note(basic, question, "Other type", home)
    other = note(reverse, "Another question", "Checksum collision", sub)
    # Exercise the equality check after the indexed lookup.
    col.db.execute("update notes set csum=(select csum from notes where id=?) where id=?", first.id, other.id)
    a,b = first.cards()
    a.odid,a.did = sub,filtered
    a.flags,a.queue,a.type,a.reps,a.lapses,a.ivl = 35,2,3,7,2,13
    col.update_card(a)
    col.sched.suspend_cards([b.id])
    col.set_deck([b.id],home)
    cloze = note(col.models.by_name("Cloze"), "{{c2::海}} {{c7::川}}", "", home)
    missing = note(basic,"Missing deck","",home)
    col.db.execute("update cards set did=123 where nid=?", missing.id)
    empty = note(basic,"No siblings","",home)
    col.db.execute("delete from cards where nid=?", empty.id)
    cases = []
    for term, idx, skip in [(question,0,None),(question,1,None),(question,99,None),
                             (question,0,first.id), (question.replace("e\u0301","é"),0,None),
                             ('<img src="wave.png">',0,None),("Another question",0,None)]:
        args = {"modelId":reverse["id"], "firstField":term, "index":idx}
        if skip is not None:
            args["noteId"] = skip
        cases.append([args,editor_duplicates(col,args)])
    print(json.dumps({"details":[[n.id,note_details(col,n.id)] for n in [first,second,cloze,missing,empty]],
                      "duplicates":cases, "missingDeck":col.decks.name(123)}))
finally:
    col.close()
