"""Compare Orbit's mapped JSON with Anki's CSV importer on copies of one profile."""
import csv
import json
from contextlib import closing
from pathlib import Path
from shutil import copyfile
import sys

from anki.collection import Collection
from anki.import_export_pb2 import ImportCsvRequest


def seed(folder):
    with closing(Collection(str(folder / "seed.anki2"))) as col:
        basic = col.models.by_name("Basic")
        secondary = col.decks.id("Other")
        note = col.new_note(basic)
        note.fields = ["Existing", "Keep this answer"]
        note.tags = ["original"]
        note.guid = "seed-guid"
        col.add_note(note, 1)
        print(json.dumps({"typeId": basic["id"], "deckId": secondary}))


def snapshot(col, result):
    notes = []
    for nid in col.find_notes(""):
        n = col.get_note(nid)
        decks = sorted((c.ord, col.decks.name(c.did)) for c in n.cards())
        # Anki generates fresh GUIDs when a row has no supplied GUID.
        guid = n.guid if n.guid.startswith(("seed-", "mapped-")) else None
        notes.append((n.fields, sorted(n.tags), n.note_type()["name"], decks, guid))
    groups = {field.name: [list(note.fields) for note in value]
              for field, value in result.log.ListFields() if field.is_repeated}
    return (sorted(notes, key=repr), result.log.found_notes, result.log.dupe_resolution, groups)


def compare(folder, case):
    spec = json.loads((folder / (case + ".case")).read_text())
    path = folder / (case + ".tsv")
    with path.open("w", encoding="utf-8", newline="") as stream:
        stream.write("#separator:tab\n" + spec["headers"])
        writer = csv.writer(stream, delimiter="\t", lineterminator="\r\n")
        writer.writerows(spec["rows"])
    outputs = []
    for mode in ("csv", "json"):
        target = folder / (case + "-" + mode + ".anki2")
        copyfile(folder / "seed.anki2", target)
        with closing(Collection(str(target))) as col:
            if mode == "json":
                result = col.import_json_file(str(folder / (case + ".json")))
            else:
                metadata = col.get_csv_metadata(str(path), None)
                opts = spec["options"]
                if opts["deckId"] is not None:
                    metadata.deck_id = opts["deckId"]
                if opts["typeId"] is not None:
                    metadata.global_notetype.id = opts["typeId"]
                    metadata.global_notetype.field_columns[:] = opts["fields"]
                if not metadata.force_is_html:
                    metadata.is_html = opts["html"]
                metadata.tags_column = opts["tagsColumn"]
                metadata.dupe_resolution = opts["duplicates"]
                metadata.match_scope = opts["scope"]
                metadata.global_tags[:] = col.tags.split(opts["tags"])
                metadata.updated_tags[:] = col.tags.split(opts["updatedTags"])
                result = col.import_csv(ImportCsvRequest(path=str(path), metadata=metadata))
            outputs.append(snapshot(col, result))
    assert outputs[0] == outputs[1], (case, outputs)


folder = Path(sys.argv[2])
if sys.argv[1] == "seed":
    seed(folder)
else:
    for case in sorted(folder.glob("*.case")):
        compare(folder, case.stem)
