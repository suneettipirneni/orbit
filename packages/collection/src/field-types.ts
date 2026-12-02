import type { Commands } from "@orbit/contracts";
import { addingDefaults } from "./adding-defaults.ts";
import { withReadOnlyCollection } from "./read-only-collection.ts";

export function readFieldTypes(path: string): Commands["fieldTypes"]["output"] {
  return withReadOnlyCollection(path, (db) => {
    const { models, typeId } = addingDefaults(db);
    return { models, selected: typeId };
  });
}
