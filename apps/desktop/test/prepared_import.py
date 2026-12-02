"""Commit a staged Node import on the active collection's owning connection."""
from anki.import_export_pb2 import ImportAnkiPackageRequest
from aqt.operations import QueryOp, on_op_finished


def package_options(col):
    preset = col._backend.get_import_anki_package_presets()
    return {field.name: getattr(preset, field.name) for field in preset.DESCRIPTOR.fields}


def destination(col, deck_id):
    deck = col.decks.get(deck_id, default=False)
    if not deck:
        raise ValueError("The destination deck was removed. Choose the file again.")
    return deck["name"]


def merge(col, path, options, deck_id):
    if deck_id is not None:
        destination(col, deck_id)
        return col.import_json_file(str(path))
    return col.import_anki_package(ImportAnkiPackageRequest(package_path=str(path), options=options))


def prepared_import(mw, args, reply, imports):
    imports.require_current(mw, args)
    current = mw.col
    deck_id = args.get("deckId") if args["kind"] == "mnemosyne" else None
    def apply(col):
        if col is not current or imports.collection_id != args["collectionId"]:
            raise ValueError("The open collection changed. Choose the file again.")
        with open(args["logPath"], "xb") as output:
            result = merge(col, args["path"], args.get("options"), deck_id)
            try:
                output.write(result.log.SerializeToString())
                output.flush()
            except OSError as exc:
                return result.changes, f"Import completed. Its results could not be saved. {exc}"
        return result.changes, None

    def done(outcome):
        changes, error = outcome
        if mw.col is current and imports.collection_id == args["collectionId"]:
            on_op_finished(mw, changes, None)
        reply(error=error)

    QueryOp(parent=mw, op=apply, success=done).failure(lambda e: reply(error=e)).run_in_background()
