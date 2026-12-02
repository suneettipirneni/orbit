import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { tagCaseFold } from "../../tag-case-fold.ts";
import {
  modelFor,
  newPartId,
  requireRevision,
  uniqueName,
  updateModel,
  type Field,
} from "./model.ts";

export function saveFields(core: CoreCollection, input: Commands["saveFields"]["input"]) {
  const model = modelFor(core, input.modelId);
  requireRevision(
    core,
    input.modelId,
    input.revision,
    "This note type changed. Reopen Manage fields to load its latest fields.",
  );
  model.name = uniqueName(core, input.name, input.modelId);
  const used = new Set<number>();
  const names = new Set<string>();
  const fields = input.fields.map((row): Field => {
    const index = row.source;
    if (
      index !== null &&
      (!Number.isInteger(index) || index < 0 || index >= model.fields.length || used.has(index))
    )
      throw Error("The field list contains an invalid original position.");
    if (index !== null) used.add(index);
    const name = row.name.trim();
    // Field, template and model names cannot contain Anki’s record separator.
    // oxlint-disable-next-line no-control-regex
    if (!name || "#^/".includes(name[0]) || /[:{}"\n\r\x00\x1f]/u.test(name))
      throw Error("Enter a valid field name without template delimiters.");
    const folded = tagCaseFold(name);
    if (names.has(folded)) throw Error("Field names must be unique.");
    names.add(folded);
    if (!row.font.trim() || !Number.isInteger(row.size) || row.size < 1 || row.size > 999)
      throw Error("Choose a field font and a size between 1 and 999.");
    const existing = index === null ? undefined : model.fields[index];
    return {
      ...existing,
      name,
      config: {
        ...(existing?.config ?? { id: newPartId() }),
        fontName: row.font,
        fontSize: row.size,
        rtl: row.rtl,
        sticky: row.sticky,
        plainText: row.plainText,
        collapsed: row.collapsed,
        excludeFromSearch: row.excludeFromSearch,
        description: row.description,
      },
    };
  });
  const removed = model.fields.filter((_, index) => !used.has(index));
  if (removed.some((f) => f.config.preventDeletion))
    throw Error("A required field cannot be removed.");
  if (
    removed.length &&
    Number(core.query("SELECT count(*) FROM notes WHERE mid = ?", [input.modelId])[0][0]) !==
      input.confirmedRemovalCount
  )
    throw Error("Review the current note count before removing fields. Reopen Manage fields.");
  const sort = fields[input.sortIndex];
  if (!Number.isInteger(input.sortIndex) || !sort) throw Error("Choose a sort field.");
  model.fields = fields;
  if (sort.ord) model.config.sortFieldIdx = sort.ord.val;
  updateModel(core, model);
  if (!sort.ord) {
    const saved = modelFor(core, input.modelId);
    if (saved.config.sortFieldIdx !== input.sortIndex) {
      const { lastStep } = core.invoke<{ lastStep: number }>("GetUndoStatus");
      saved.config.sortFieldIdx = input.sortIndex;
      try {
        updateModel(core, saved);
      } catch (error) {
        core.invoke("Undo");
        throw error;
      }
      core.invoke("MergeUndoEntries", { val: lastStep });
    }
  }
}
