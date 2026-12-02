"""Import a deck package while its options and results stay in the workspace."""
from uuid import uuid4

from prepared_import import merge, package_options
from aqt.operations import QueryOp, on_op_finished
from text_import import report


def offer_import(mw, path, prompts, imports, reply, *, mnemosyne=False, preview=None):
    collection = mw.col
    fields = {}
    if not mnemosyne:
        fields["packageOptions"] = preview["packageOptions"] if preview else package_options(collection)
    name = preview["filename"] if preview else path.name
    if preview:
        fields["importCounts"] = preview["counts"]
        if mnemosyne:
            fields["destinationDeck"] = preview["destinationDeck"]

    def prepare(choice):
        if choice is False:
            reply()
            return

        def run(col):
            if col is not collection:
                raise ValueError("The open profile changed. Open the package again.")
            return merge(col, path, choice, preview["deckId"] if mnemosyne else None)

        def done(result):
            if mw.col is not collection:
                prompts.finish(ticket)
                reply(error="The open profile changed during import.")
                return
            token = uuid4().hex
            summary = report(result.log)
            imports.package_logs[token] = (collection, result.log)
            on_op_finished(mw, result, None)
            prompts.finish(ticket)
            def close(_):
                imports.package_logs.pop(token, None)
                reply()

            prompts.ask("Import complete", name, None, close,
                        importResult=dict(summary=summary, token=token))

        def failed(error):
            prompts.finish(ticket)
            reply(error=error)

        QueryOp(parent=mw, op=run, success=done).failure(failed).run_in_background()

    title = "Import Mnemosyne database" if mnemosyne else "Import deck package"
    ticket = prompts.ask(title, name, "Import", prepare, importFile=True, **fields)
