# Note text export fixtures

`collection.sqlite.gz` holds a SQLite snapshot of a synthetic Anki 26.09.4 collection. That release’s `Collection.export_note_csv` wrote all five TSV files. The tests compare raw UTF-8 bytes, including the final newline. [Anki’s note CSV exporter](https://github.com/ankitects/anki/blob/26.09.4/rslib/src/import_export/text/csv/export.rs)

| File            | Export                                                            |
| --------------- | ----------------------------------------------------------------- |
| `all-html.tsv`  | All notes with HTML, GUID, note type, deck and tags               |
| `all-plain.tsv` | All notes with the same metadata and stripped HTML                |
| `bare.tsv`      | All notes with plain fields alone                                 |
| `child.tsv`     | Notes in the Japanese child deck with plain fields, deck and tags |
| `selected.tsv`  | The reversed note with HTML and its note type                     |

The selected note has one card in the Japanese child deck and another in a separate deck. A second note has three fields, so the exporter must pad two-field notes when both types are in scope.

`historical.sqlite.gz` contains the original `collection.anki2` entry from Anki’s `update1.apkg` fixture. [Original archive, provenance and license](../../../../anki-renderer/test/fixtures/anki-2.1.49/README.md)
