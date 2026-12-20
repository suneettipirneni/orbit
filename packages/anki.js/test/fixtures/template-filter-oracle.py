"""Run the pinned backend's full card-export rendering path for filter fixtures."""
import json
import sys
from tempfile import TemporaryDirectory

from anki.collection import Collection
from anki.utils import to_json_bytes


def flattened(nodes):
    return "".join(n.text if n.WhichOneof("value") == "text" else n.replacement.current_text for n in nodes)


with TemporaryDirectory() as temp:
    col = Collection(temp + "/renderer.anki2")
    try:
        model = col.models.by_name("Basic")
        results = []
        for spec in json.load(sys.stdin):
            note = col.new_note(model)
            note.fields = [spec["value"], "back"]
            replacement = "{{" + ":".join([*spec["filters"], "Front"]) + "}}"
            template = dict(model["tmpls"][0], qfmt="Q/" + replacement + "/Q", afmt="A/" + replacement + "/A")
            rendered = col._backend.render_uncommitted_card_legacy(
                note=note._to_backend_note(), card_ord=spec.get("ordinal", 0), template=to_json_bytes(template),
                fill_empty=False, partial_render=False)
            results.append([flattened(rendered.question_nodes)[2:-2], flattened(rendered.answer_nodes)[2:-2]])
        print(json.dumps(results))
    finally:
        col.close()
