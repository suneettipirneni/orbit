import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { basename, join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import type { MediaCheck } from "@orbit/contracts";

interface Checked {
  unused: string[];
  missing: string[];
  missingMediaNotes: string[];
  report: string;
  haveTrash: boolean;
}

export function checkMedia(core: CoreCollection): MediaCheck {
  const report = core.invoke<Checked>("CheckMedia");
  const folder = core.mediaDirectory;
  const unused: MediaCheck["unused"] = [];
  for (const name of report.unused.sort()) {
    if (name !== basename(name)) continue;
    const stat = lstatSync(join(folder, name), { bigint: true, throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    // A filename alone must never authorize trashing a replacement file.
    const identity = [folder, name, stat.dev, stat.ino, stat.ctimeNs, stat.size].map(String);
    const id = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
    unused.push({ id, name, size: Number(stat.size) });
  }
  return {
    unused,
    missing: report.missing.sort(),
    missingNotes: report.missingMediaNotes.map(Number),
    report: report.report,
    haveTrash: report.haveTrash,
    checked: Date.now(),
  };
}

export function trashUnused(core: CoreCollection, ids: string[]) {
  const wanted = new Set(ids);
  const names = checkMedia(core)
    .unused.filter((file) => wanted.has(file.id))
    .map((file) => file.name);
  if (!wanted.size || wanted.size !== names.length)
    throw Error("The selected files changed or are now in use. Run the media check again.");
  core.invoke("TrashMediaFiles", { fnames: names });
  return checkMedia(core);
}
