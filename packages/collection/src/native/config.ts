import type { CoreCollection } from "@orbit/anki-core";

export function config<T>(core: CoreCollection, key: string, fallback: T): T {
  try {
    const { json } = core.invoke<{ json: string }>("GetConfigJson", { val: key });
    return JSON.parse(Buffer.from(json, "base64").toString());
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ANKI_NOT_FOUND_ERROR") return fallback;
    throw error;
  }
}

export function setConfig(core: CoreCollection, key: string, value: unknown, undoable = false) {
  core.invoke(undoable ? "SetConfigJson" : "SetConfigJsonNoUndo", {
    key,
    valueJson: Buffer.from(JSON.stringify(value)).toString("base64"),
    undoable,
  });
}
