"""Open OS-delivered files in the active profile and acknowledge each closed importer."""
from pathlib import Path

from deck_package import offer_import
from aqt.import_export.importing import ColpkgImporter, import_collection_package_op
from aqt.operations import QueryOp


def open_package(mw, filename, reply, prompts, imports):
    path = Path(filename)
    if not path.is_absolute() or path.suffix.lower() not in (".apkg", ".colpkg") or not path.is_file():
        raise ValueError("Choose an existing Anki deck or collection package.")
    if not ColpkgImporter.can_import(path.name.lower()):
        offer_import(mw, path, prompts, imports, reply)
        return

    profile = mw.pm.name
    collection = mw.col
    def backed_up(_):
        if mw.col is not collection or mw.pm.name != profile:
            reply(error="The open profile changed. Open the package again.")
            return

        def restored(error=None):
            mw.loadCollection()
            reply(error=error)

        mw.unloadCollection(lambda: import_collection_package_op(mw, str(path), restored)
                            .failure(restored).run_in_background())

    def answer(accepted):
        if not accepted:
            reply()
        elif mw.col is not collection or mw.pm.name != profile:
            reply(error="The open profile changed. Open the package again.")
        else:
            QueryOp(parent=mw, op=lambda _: mw.create_backup_now(), success=backed_up).with_progress().failure(
                lambda error: reply(error=error)).run_in_background()

    prompts.ask("Replace collection?", f"Replace the collection in {profile} with {path.name}? "
                "Orbit will first back up the current collection.", "Replace collection", answer)
