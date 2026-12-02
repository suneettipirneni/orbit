"""Record Anki's editor payloads for card- and note-targeted opens."""
import json
import sys
from pathlib import Path
from anki.collection import Collection

test = Path(__file__).resolve().parents[1]
sys.path.extend([str(test), str(test / "oracle")])
from editor_oracle import editable_note

col = Collection(sys.argv[1])
try:
    rows = []
    def capture(note):
        rows.append([{"noteId":note.id}, editable_note(col, note_id=note.id)])
        for cid in note.card_ids():
            rows.append([{"cardId":cid}, editable_note(col, cid)])

    model = col.models.by_name("Basic (and reversed card)")
    model["flds"][0].update(font="Noto Sans", sticky=True, size=29, description="العربية", rtl=True, collapsed=True, plainText=True)
    col.models.update_dict(model)
    reverse = col.new_note(model)
    reverse.fields = ['<div title="海">波🌊</div>\n[sound:波.mp3]', 'a\tb\\c\u2028"𐀀"']
    reverse.tags = ["𐀀", "\ue010", "日本::雪"]
    col.add_note(reverse, col.decks.id("Study::𐀀"))
    second = reverse.cards()[1]
    second.odid = second.did
    second.did = col.decks.new_filtered("Study::\ue010")
    col.update_card(second)
    capture(reverse)

    model = col.models.by_name("Cloze")
    model["tmpls"][0]["qfmt"] = "{{#Text}}{{type:cloze:Text}}{{/Text}}<!--{{cloze:Back Extra}}-->"
    model["tmpls"][0]["afmt"] = "{{cloze:Text}}{{cloze:Back Extra}}"
    col.models.update_dict(model)
    note = col.new_note(model)
    note.fields = ["{{c2::星}} and {{c5::月}}", "{{c4::only on the answer}}"]
    col.add_note(note, 1)
    capture(note)

    model = col.models.copy(model)
    model["tmpls"][0]["qfmt"] = "{{=<% %>=}}<%cloze:Text%><%^Text%><%cloze:Back Extra%><%/Text%>"
    col.models.update_dict(model, skip_checks=True)
    alternate = col.new_note(model)
    alternate.fields = ["{{c1::Mars}}", "{{c2::Earth}}"]
    col.add_note(alternate, 1)
    capture(alternate)
    col.add_image_occlusion_notetype()
    occluded = col.new_note(col.models.by_name("Image Occlusion"))
    occluded.fields[0] = "{{c1::image-occlusion:rect:left=.2:top=.3:width=.1:height=.1}}"
    occluded.fields[1] = '<img src="map.png">'
    col.add_note(occluded, 1)
    capture(occluded)
    missing = col.new_note(col.models.by_name("Basic"))
    missing.fields = ["Missing deck", ""]
    col.add_note(missing, 1)
    col.db.execute("update cards set did=123 where nid=?", missing.id)
    capture(missing)
    basic = col.new_note(col.models.by_name("Basic"))
    basic.fields = ["No cards", "An imported orphan"]
    col.add_note(basic, 1)
    col.db.execute("delete from cards where nid=?", basic.id)
    capture(basic)
    print(json.dumps(rows))
finally:
    col.close()
