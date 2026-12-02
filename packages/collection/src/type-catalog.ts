import { tmpdir } from "node:os";
import { withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { readSnapshotModels } from "@orbit/anki-renderer/node/template";
import { fieldTextWithMedia } from "@orbit/anki-renderer/node/field-text";
import type { CatalogType } from "@orbit/contracts";
import { orderedNames } from "./ordered-names.ts";

// Unused templates display their source with media filenames, as in Anki's text stripper.
function sourceSnippet(format: string) {
  // JavaScript trim also removes BOM; Python str.strip instead includes U+001C–001F.
  const stripped = fieldTextWithMedia(format).replace(
    // oxlint-disable-next-line no-control-regex
    /^[\p{White_Space}\u001c-\u001f]+|[\p{White_Space}\u001c-\u001f]+$/gu,
    "",
  );
  return Array.from(stripped).slice(0, 240).join("");
}

export async function readTypeCatalog(path: string) {
  return withAnkiMetadataRead(path, tmpdir(), (db) => {
    const models = readSnapshotModels(db);
    const counts = new Map(
      db
        .prepare("SELECT mid, count(*) AS total, min(id) AS first FROM notes GROUP BY mid")
        .all()
        .map((row) => [Number(row.mid), row]),
    );
    const cards = db.prepare("SELECT id,ord FROM cards WHERE nid=? ORDER BY ord,id");
    const samples: { modelId: number; ordinal: number; cardId: number }[] = [];
    const types: CatalogType[] = [];
    for (const [key, model] of models) {
      const id = Number(key);
      const count = counts.get(id);
      const sampleId = count ? Number(count.first) : null;
      const cloze = model.type === 1;
      const used = new Set<number>();
      if (sampleId !== null) {
        for (const row of cards.iterate(sampleId)) {
          const ordinal = cloze ? 0 : Number(row.ord);
          if (used.has(ordinal) || !model.tmpls[ordinal]) continue;
          used.add(ordinal);
          samples.push({ modelId: id, ordinal, cardId: Number(row.id) });
          if (cloze) break;
        }
      }
      types.push({
        id,
        name: model.name,
        notes: Number(count?.total ?? 0),
        sampleId,
        cloze,
        sort: model.sortf ?? 0,
        fields: model.flds.map((field) => ({
          name: field.name,
          required: !!field.preventDeletion,
        })),
        templates: model.tmpls.map((t, ordinal) => ({
          name: t.name,
          front: used.has(ordinal) ? "" : sourceSnippet(t.qfmt),
          back: used.has(ordinal) ? "" : sourceSnippet(t.afmt),
          sample: false,
        })),
      });
    }
    return { types: orderedNames(types), samples };
  });
}
export type CatalogSource = Awaited<ReturnType<typeof readTypeCatalog>>;
