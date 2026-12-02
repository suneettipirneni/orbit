"""Create an Anki collection and report the upstream reference matches for each file."""
import json
import sys

from anki.collection import Collection

col = Collection(sys.argv[1])
try:
    name = col.media.write_data("area & angles.png", b"diagram")
    similar = col.media.write_data("other " + name, b"other")
    files = [name, similar, "_grid.png", "_sound.wav", "_font.woff", "_theme.css", "unused.mp3", "shared.jpg"]
    for filename in files[2:]:
        col.media.write_data(filename, filename.encode())
    rev = col.models.by_name("Basic (and reversed card)")
    rev["tmpls"][0]["qfmt"] += '<script>const img="_grid.png"</script>'
    rev["tmpls"][1]["afmt"] += '[sound:_sound.wav]'
    rev["css"] += '@import "_theme.css"; .card {font-family: url(_font.woff)}'
    col.models.save(rev)
    home = col.decks.add_normal_deck_with_name("Math::Geometry").id
    temp = col.decks.new_filtered("Temporary study")
    note = col.new_note(rev)
    note.fields = ["Find the angle", '<img alt="A > B" src="area &amp; angles.png">']
    note.tags = ["Geometry", "Lesson::Three", "Straße", "Strau"]
    col.add_note(note, home)
    col.db.execute("update cards set odid=did,did=? where id=?", temp, note.card_ids()[0])
    other = col.new_note(col.models.by_name("Basic"))
    other.fields = [f"[sound:{name}]", f'<object data="{similar}">']
    other.tags = ["lesson"]
    col.add_note(other, 1)

    # Span multiple deck-count batches, with a repeated reference in each note.
    for i in range(1025):
        filler = col.new_note(col.models.by_name("Basic"))
        filler.fields = [f'Example {i} <img src="shared.jpg">', '<img src="shared.jpg">']
        col.add_note(filler, home if i % 3 == 0 else 1)
    high = col.new_note(col.models.by_name("Basic"))
    high.fields = ["Sample", f"[sound:{similar}]"]
    col.add_note(high, 1)
    large_id = 2**63 - 1
    col.db.execute("update cards set nid=? where nid=?", large_id, high.id)
    col.db.execute("update notes set id=? where id=?", large_id, high.id)

    expected = {}
    for filename in files:
        matched = [row for row in col.db.all("select id,flds,tags from notes order by id")
                   if filename in col._backend.extract_media_files(row[1])]
        nids = [row[0] for row in matched]
        counts = {}
        for did, odid in col.db.all("select did,odid from cards where nid in (select value from json_each(?))", json.dumps(nids)):
            deck = col.decks.name(odid or did)
            counts[deck] = counts.get(deck, 0) + 1
        expected[filename] = {
            "notes": [n if abs(n) < 2**53 else str(n) for n in nids], "cards": sum(counts.values()),
            "decks": [{"name": k, "cards": v} for k,v in sorted(counts.items(), key=lambda kv:-kv[1])],
            "tags": sorted({t for _,_,tags in matched for t in tags.split()}, key=str.casefold),
            "noteTypes": sorted([model.name for model in col.models.all_names_and_ids()
                                 if filename in col.media.extract_static_media_files(model.id)], key=str.casefold),
        }
    print(json.dumps(expected))
finally:
    col.close()
