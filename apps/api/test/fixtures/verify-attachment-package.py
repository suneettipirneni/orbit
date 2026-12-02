"""Check that Anki can render and export the note authored through Orbit's Node API."""
from contextlib import closing
from pathlib import Path
import sys

from anki.collection import Collection
from anki.import_export_pb2 import ExportAnkiPackageOptions, ImportAnkiPackageOptions, ImportAnkiPackageRequest

source = Path(sys.argv[1])
package = source.with_suffix(".apkg")
with closing(Collection(str(source))) as col:
    card = col.get_card(col.find_cards("")[0])
    name = card.answer_av_tags()[0].filename
    assert name == col.media.write_data("听 & repeat.wav", b"second")
    col.export_anki_package(out_path=str(package), options=ExportAnkiPackageOptions(with_media=True), limit=None)
with closing(Collection(str(source.with_name("reader.anki2")))) as restored:
    restored.import_anki_package(ImportAnkiPackageRequest(package_path=str(package), options=ImportAnkiPackageOptions()))
    card = restored.get_card(restored.find_cards("")[0])
    assert card.answer_av_tags()[0].filename == name
    assert (Path(restored.media.dir()) / name).read_bytes() == b"second"
