import { writeTextRecords } from "./write-text-records.ts";
import { DatabaseSync } from "node:sqlite";
import type { ExportRequest } from "@orbit/contracts";
import { exportField, tsvRecord } from "./note-text-fields.ts";
import { exportMetadata, selectTextExportRows } from "./note-text-scope.ts";

interface NoteRow {
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Identifier of the note's model. */
  mid: string;
  /** Tags attached to the notes. */
  tags: string;
  /** Stored field contents in schema order. */
  flds: string;
  /** Deck identifier recorded on the card. */
  did: string | null;
}

/** Write to a new staging file. The caller publishes the completed file at the chosen destination. */
export async function writeNoteText(
  databasePath: string,
  outputPath: string,
  args: ExportRequest,
): Promise<number> {
  if (args.format !== "notes") throw Error("Choose the notes in plain text format.");
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    db.exec("begin");
    const { decks, types } = exportMetadata(db);
    selectTextExportRows(db, args, decks);
    const options = new Set(args.include);
    const includeHtml = options.has("html");
    const metadata = (["guid", "notetype", "deck"] as const).filter((key) => options.has(key));
    // A note stores its fields in ordinal order with one byte between fields.
    // Count bytes so embedded NULs and multibyte text both round-trip.
    const width = Number(
      db
        .prepare(`select coalesce(max(
      1 + length(cast(flds as blob)) - length(cast(replace(flds, char(31), '') as blob))
    ), 0) as width from notes where id in (select id from export_rows)`)
        .get()?.width,
    );
    const deckColumn = options.has("deck")
      ? "(select did from cards where nid = n.id order by ord, id limit 1)"
      : "null";
    const notes =
      db.prepare(`select n.guid, cast(n.mid as text) as mid, n.tags, n.flds, cast(${deckColumn} as text) as did
      from notes n where n.id in (select id from export_rows) order by n.id`);
    let count = 0;
    function* records() {
      yield `#separator:tab\n#html:${includeHtml}\n`;
      for (const [index, key] of metadata.entries()) yield `#${key} column:${index + 1}\n`;
      if (options.has("tags")) yield `#tags column:${metadata.length + width + 1}\n`;
      for (const note of notes.iterate() as unknown as Iterable<NoteRow>) {
        const fields = note.flds.split("\x1f").map((field) => exportField(field, includeHtml));
        while (fields.length < width) fields.push("");
        const names = {
          guid: note.guid,
          notetype: types.get(note.mid) ?? "",
          deck: decks.get(note.did ?? "") ?? "",
        };
        const row = [...metadata.map((key) => names[key]), ...fields];
        if (options.has("tags")) row.push(note.tags.split(" ").filter(Boolean).join(" "));
        yield tsvRecord(row);
        count++;
      }
    }
    await writeTextRecords(outputPath, records());
    return count;
  } finally {
    db.close();
  }
}
