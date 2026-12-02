import { DatabaseSync } from "node:sqlite";
import {
  renderExportCard,
  snapshotModels,
  createExportRenderDiagnostics,
  localizedExportDiagnostics,
} from "@orbit/anki-renderer/node/template";
import type { ExportRequest } from "@orbit/contracts";
import { exportField, tsvRecord } from "./note-text-fields.ts";
import { exportMetadata, selectTextExportRows } from "./note-text-scope.ts";
import { writeTextRecords } from "./write-text-records.ts";

export async function writeCardText(
  snapshotPath: string,
  outputPath: string,
  args: ExportRequest,
  translations?: string | { langs: string[]; resources: string[] },
): Promise<number> {
  if (args.format !== "cards") throw Error("Choose the cards in plain text format.");
  const models = snapshotModels(snapshotPath);
  const db = new DatabaseSync(snapshotPath, { readOnly: true, allowExtension: false });
  try {
    db.exec("pragma trusted_schema=off; begin");
    const { decks } = exportMetadata(db);
    selectTextExportRows(db, args, decks);
    const cards = db.prepare(`select c.id, c.ord, c.flags, c.did, c.odid, n.mid, n.tags, n.flds
      from export_rows r join cards c on c.id=r.id left join notes n on n.id=c.nid order by r.id`);
    cards.setReadBigInts(true);
    const html = args.include.includes("html");
    const diagnostics =
      typeof translations === "object"
        ? createExportRenderDiagnostics(translations)
        : localizedExportDiagnostics(translations ?? "en");
    let count = 0;
    function* records() {
      yield `#separator:tab\n#html:${html}\n`;
      for (const row of cards.iterate()) {
        const model = models.get(String(row.mid));
        if (!model) throw Error("Card " + row.id + " is missing its note type.");
        const cardOrdinal = Number(row.ord);
        const isCloze = model.type === 1;
        const template = model.tmpls[isCloze ? 0 : cardOrdinal];
        if (!template) throw Error("Card " + row.id + " is missing its template.");
        const values = String(row.flds).split("\x1f");
        const { question, answer } = renderExportCard({
          questionTemplate: template.qfmt,
          answerTemplate: template.afmt,
          templateName: template.name,
          cardId: String(row.id),
          cardOrdinal,
          isCloze,
          flags: Number(row.flags),
          noteTypeName: model.name,
          deckName: decks.get(String(row.odid || row.did)) ?? "(Deck)",
          fields: Object.fromEntries(
            model.flds.slice(0, values.length).map((field, index) => [field.name, values[index]]),
          ),
          tags: String(row.tags).split(" ").filter(Boolean),
          diagnostics,
        });
        yield tsvRecord([exportField(question, html), exportField(answer, html, true)]);
        count++;
      }
    }
    await writeTextRecords(outputPath, records());
    return count;
  } finally {
    db.close();
  }
}
