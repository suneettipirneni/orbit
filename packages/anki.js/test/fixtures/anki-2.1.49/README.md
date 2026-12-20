# Historical deck packages

These seven unmodified test packages appear in the Anki 2.1.49 source tree at commit `dc80804af6a2dfd6900fb61f30fbe63b9f767311`. Their Git blob hashes match the upstream tree. Each ZIP contains a legacy `collection.anki2` database. [Upstream files](https://github.com/ankitects/anki/tree/dc80804af6a2dfd6900fb61f30fbe63b9f767311/pylib/tests/support) · [Upstream license notice](./LICENSE)

| Files                                                    | What they exercise                                                                                                                                          |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `update1.apkg`, `update2.apkg`                           | A shared note changes from “hello” to “goodbye” and retains its GUID and card ID.                                                                           |
| `diffmodeltemplates-1.apkg`, `diffmodeltemplates-2.apkg` | The front template changes while the note fields stay the same.                                                                                             |
| `diffmodels2-1.apkg`, `diffmodels2-2.apkg`               | A second card template conflicts with the first package’s note type.                                                                                        |
| `media.apkg`                                             | A numbered ZIP entry maps to `foo.wav`. The upstream placeholder contains the four bytes `abc\n`, so tests check byte preservation and reference rewriting. |
