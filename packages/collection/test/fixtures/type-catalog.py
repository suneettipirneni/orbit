"""Compare the TypeScript catalog with fields, template text and sample selection from Anki."""
import json
import sys
from pathlib import Path
from anki.collection import Collection, StripHtmlMode

col = Collection(sys.argv[1])
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "oracle"))
from type_catalog import catalog_sample_faces

def strip_html_media(text):
    return col._backend.strip_html(text=text, mode=StripHtmlMode.PRESERVE_MEDIA_FILENAMES)

def add(model, fields):
    note = col.new_note(col.models.by_name(model))
    note.fields = fields
    col.add_note(note, 1)

try:
    custom = col.models.copy(col.models.by_name("Basic"), add=False)
    custom["name"] = "ßeta"
    custom["sortf"] = 1
    custom["tmpls"][0]["qfmt"] = '<img src="lunar&amp;sky.png">{{Front}}' + "🌕" * 255
    col.models.add_dict(custom)
    col.add_image_occlusion_notetype()
    if "empty" not in sys.argv[2:]:
        add("Basic (and reversed card)", ["Largest moon", 'Titan<img src="titan.png">'])
        add("Basic (and reversed card)", ["Later question", "Later answer"])
        add("Basic (optional reversed card)", ["First", "One", ""])
        add("Basic (optional reversed card)", ["Second", "Two", "yes"])
        add("Basic (type in the answer)", ["Name our planet", "Earth"])
        add("Cloze", ["{{c3::Earth}} orbits the {{c2::Sun::star}}.", ""])
    types = []
    for m in sorted(col.models.all(), key=lambda m: m["name"].casefold()):
        notes = col.db.list("select id from notes where mid=? order by id", m["id"])
        samples = {}
        if notes:
            for card in col.get_note(notes[0]).cards():
                samples.setdefault(0 if m["type"] else card.ord, card.id)
        templates = []
        for ordinal, t in enumerate(m["tmpls"]):
            face = dict(front=strip_html_media(t["qfmt"]).strip()[:240],
                        back=strip_html_media(t["afmt"]).strip()[:240])
            if ordinal in samples:
                face = catalog_sample_faces(col, [samples[ordinal]])[0]
                face["sampleCardId"] = samples[ordinal]
            templates.append(dict(name=t["name"], sample=ordinal in samples, **face))
        types.append(dict(id=m["id"], name=m["name"], notes=len(notes),
                          sampleId=notes[0] if notes else None, cloze=bool(m["type"]),
                          sort=m["sortf"], templates=templates,
                          fields=[dict(name=f["name"], required=bool(f.get("preventDeletion"))) for f in m["flds"]]))
    print(json.dumps(types))
finally:
    col.close()
