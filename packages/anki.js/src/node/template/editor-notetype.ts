import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { legacyField, legacyTemplate } from "../package/schema11-metadata.ts";
import type { BrowserTemplateSettings } from "../../types.ts";
import { Proto } from "../package/schema-protobuf.ts";

const recordsSql = readFileSync(new URL("./note-type-records.sql", import.meta.url), "utf8");

export function readEditorNotetype(db: DatabaseSync, path: string, modelId: number) {
  const hash = createHash("sha256").update(path).update("\0");
  let model:
    | { name: string; sortIndex: number; css: string; cloze: boolean; imageOcclusion: boolean }
    | undefined;
  const fields: ReturnType<typeof legacyField>[] = [];
  const templates: {
    name: string;
    front: string;
    back: string;
    targetDeckId?: string;
    browser?: BrowserTemplateSettings;
  }[] = [];
  for (const row of db.prepare(recordsSql).iterate(modelId)) {
    const record = String(row.record);
    hash.update(record).update("\n");
    const item: { kind: string; ordinal: number; name: string; config: string } =
      JSON.parse(record);
    const config = Buffer.from(item.config, "hex");
    if (item.kind === "model") {
      const c = new Proto(config);
      model = {
        name: item.name,
        cloze: c.n(1) === 1,
        imageOcclusion: c.n(9) === 6,
        sortIndex: c.n(2),
        css: c.str(3),
      };
    } else if (item.kind === "field") {
      fields.push(legacyField({ name: item.name, ord: item.ordinal, config }));
    } else {
      const t = legacyTemplate({ name: item.name, ord: item.ordinal, config });
      const browser = { front: t.bqfmt, back: t.bafmt, font: t.bfont, size: t.bsize };
      templates.push({
        name: item.name,
        front: t.qfmt,
        back: t.afmt,
        ...(t.did && { targetDeckId: String(t.did) }),
        ...(browser.front || browser.back || browser.font || browser.size ? { browser } : {}),
      });
    }
  }
  if (!model) throw Error("This note type is no longer in the collection.");
  let occlusionFields: { masks: number; image: number } | undefined;
  if (model.imageOcclusion && fields.length >= 4) {
    // Anki falls back to positional fields if any required role tag is missing.
    const tagged = [0, 1, 2, 3].map((tag) => fields.findIndex((field) => field.tag === tag));
    const [masks, image] = tagged.every((index) => index >= 0) ? tagged : [0, 1];
    occlusionFields = { masks, image };
  }
  return { ...model, occlusionFields, revision: hash.digest("hex"), fields, templates };
}
