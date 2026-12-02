import { open } from "node:fs/promises";
import { Proto } from "../package/schema-protobuf.ts";
import { logCursor, readBytes } from "./wire.ts";

// Field numbers of anki.import_export.ImportResponse.Log, in display order.
const categories = [
  [1, "new", "Added"],
  [2, "updated", "Updated"],
  [3, "duplicate", "Unchanged"],
  [5, "first_field_match", "First field matched"],
  [4, "conflicting", "Conflicting"],
  [6, "missing_notetype", "Missing note type"],
  [7, "missing_deck", "Missing deck"],
  [8, "empty_first_field", "Empty first field"],
] as const;
const pageSize = 20;

export async function openAnkiImportLog(path: string) {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const groups = categories.map(([tag, key, label]) => ({
      tag,
      key,
      label,
      count: 0,
      pages: [] as number[],
    }));
    const cursor = logCursor(file, size);
    let found = 0;
    for (let position = 0; position < size;) {
      const field = await cursor(position);
      const group = groups.find((g) => g.tag === field.tag);
      if (group) {
        if (field.wire !== 2) throw Error("Invalid Anki import result.");
        if (group.count % pageSize === 0) group.pages.push(position);
        group.count++;
      } else if (field.tag === 10) {
        if (field.wire !== 0 || field.value > 0xffffffffn)
          throw Error("Invalid imported note count.");
        found = Number(field.value);
      }
      position = field.next;
    }
    async function rows(key: string, offset: number) {
      const group = groups.find((g) => g.key === key);
      if (!group || !Number.isSafeInteger(offset) || offset < 0)
        throw Error("Unknown import result page.");
      const result: string[][] = [];
      if (offset >= group.count) return result;
      const page = Math.floor(offset / pageSize);
      let index = page * pageSize;
      const cursor = logCursor(file, size);
      for (
        let pos = group.pages[page];
        pos < size && index < Math.min(group.count, offset + pageSize);
      ) {
        const field = await cursor(pos);
        if (field.tag === group.tag && index++ >= offset) {
          const note = new Proto(await readBytes(file, field.start, field.length));
          result.push(note.strings(2));
        }
        pos = field.next;
      }
      return result;
    }
    const report = {
      found,
      groups: await Promise.all(
        groups
          .filter((g) => g.count)
          .map(async ({ key, label, count }) => ({
            key,
            label,
            count,
            examples: await rows(key, 0),
          })),
      ),
    };
    return { report, rows, close: () => file.close() };
  } catch (error) {
    await file.close();
    throw error;
  }
}
