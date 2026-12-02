import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { closeSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { importFile } from "./import-results.ts";

function requireDeck(core: CoreCollection, deckId: number) {
  if (!core.query("SELECT id FROM decks WHERE id=?", [deckId]).length)
    throw Error("The selected deck no longer exists.");
}

export function applyMappedNotes(
  core: CoreCollection,
  input: Commands["applyMappedNotes"]["input"],
) {
  if (input.deckId !== null) requireDeck(core, input.deckId);
  if (input.typeId !== null) {
    const fields = core.query("SELECT name FROM fields WHERE ntid=? ORDER BY ord", [input.typeId]);
    if (
      !fields.length ||
      fields.length !== input.fields.length ||
      fields.some(([name], i) => name !== input.fields[i])
    )
      throw Error("The note type changed. Choose the file again.");
  }
  const { log, found } = importFile(core, input.path);
  try {
    writeFileSync(input.logPath, log, { flag: "wx", mode: 0o600 });
    return { found, detailsSaved: true };
  } catch {
    // A missing receipt must not prompt a second commit of the same import.
    return { found, detailsSaved: false };
  }
}

export function commitPreparedFile(
  core: CoreCollection,
  input: Commands["commitPreparedFile"]["input"],
) {
  if (input.kind === "mnemosyne") requireDeck(core, input.deckId);
  const fd = openSync(input.logPath, "wx", 0o600);
  let committed = false;
  try {
    const options = input.kind === "deck" ? (input.options ?? input.packageOptions) : undefined;
    const { log } = importFile(core, input.path, options);
    committed = true;
    writeFileSync(fd, log);
  } catch (error) {
    if (committed)
      throw Error("Import completed. Its results could not be saved.", { cause: error });
    throw error;
  } finally {
    closeSync(fd);
    if (!committed) unlinkSync(input.logPath);
  }
  return null;
}
