import type { CoreCollection } from "@orbit/anki-core";
import type { ImportOptions } from "../collection.ts";

const policies = { ifNewer: 0, always: 1, never: 2 };

function policy(options: ImportOptions, key: "updateNotes" | "updateNoteTypes") {
  const value = options[key] ?? "ifNewer";
  if (!Object.hasOwn(policies, value)) throw Error(key + " must be ifNewer, always, or never.");
  return policies[value];
}

export function importDeckPackage(core: CoreCollection, path: string, options: ImportOptions) {
  const { log } = core.invoke<{
    log: Record<"new" | "updated" | "duplicate" | "conflicting", unknown[]>;
  }>("ImportAnkiPackage", {
    packagePath: path,
    options: {
      withScheduling: options.withScheduling ?? false,
      withDeckConfigs: options.withDeckConfigs ?? true,
      mergeNotetypes: options.mergeNoteTypes ?? false,
      updateNotes: policy(options, "updateNotes"),
      updateNotetypes: policy(options, "updateNoteTypes"),
    },
  });
  return {
    added: log.new.length,
    updated: log.updated.length,
    duplicates: log.duplicate.length,
    conflicts: log.conflicting.length,
  };
}
