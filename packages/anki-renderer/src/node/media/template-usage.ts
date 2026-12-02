import { modelMediaReferences } from "../media-references.ts";
import { withAnkiMetadataRead } from "../package/live-metadata.ts";
import { readSnapshotModels } from "../template/snapshot.ts";

/** Map each static template asset to the note types that actually reference it. */
export function readTemplateMediaUsage(path: string, scratch: string) {
  return withAnkiMetadataRead(path, scratch, (db) => {
    const usage = new Map<string, string[]>();
    for (const model of readSnapshotModels(db).values()) {
      for (const name of new Set(modelMediaReferences(model))) {
        const types = usage.get(name);
        if (types) types.push(model.name);
        else usage.set(name, [model.name]);
      }
    }
    return usage;
  });
}
