import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { basename, join } from "node:path";
import type { CoreCollection } from "@orbit/anki.js";
import type { MediaCheck } from "@orbit/contracts";

interface Checked {
  /** Files that have no matching references in the collection. */
  unused: string[];
  /** References that could not be resolved. */
  missing: string[];
  /** Notes that reference unavailable media. */
  missingMediaNotes: string[];
  /** Details returned by the latest check. */
  report: string;
  /** Whether there are deleted media files available to restore. */
  haveTrash: boolean;
}

// Bind a cleanup selection to one version of a regular file. Reuse
// the same check after archiving, since the independent media worker
// can install a peer replacement while a large recording is copied.
function candidate(folder: string, name: string) {
  if (name !== basename(name)) return;
  const stat = lstatSync(join(folder, name), { bigint: true, throwIfNoEntry: false });
  if (!stat?.isFile()) return;
  const identity = [folder, name, stat.dev, stat.ino, stat.ctimeNs, stat.size].map(String);
  const id = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  return { id, name, size: Number(stat.size) };
}

export function checkMedia(core: CoreCollection): MediaCheck {
  const report = core.invoke<Checked>("CheckMedia");
  // A template can assemble a filename from fields. An offline edit
  // can also need an older attachment. Ask the native owner while
  // this command holds the collection queue. trashUnused runs this check
  // again because a peer can change the recovery set after preview.
  const { names, incomplete, scriptedMedia } = report.unused.length
    ? core.invoke<{ names: string[]; incomplete?: boolean; scriptedMedia?: boolean }>("OrbitSync", {
        action: "mediaCleanup",
        names: report.unused,
      })
    : { names: [], incomplete: false, scriptedMedia: false };
  const folder = core.mediaDirectory;
  const unused: MediaCheck["unused"] = [];
  for (const name of names.sort()) {
    const file = candidate(folder, name);
    if (file) unused.push(file);
  }
  return {
    unused,
    retained: report.unused.length - names.length,
    awaitingReplay: !!incomplete,
    scriptedMedia: !!scriptedMedia,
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
  // Finish the entire batch before moving any file. On an archive error
  // the user can retry without first having to restore a partial deletion.
  core.invoke("OrbitSync", { action: "retainBeforeTrash", names });
  for (const name of names) {
    const current = candidate(core.mediaDirectory, name);
    if (!current || !wanted.has(current.id))
      throw Error("The selected files changed while saving copies. Run the media check again.");
  }
  core.invoke("TrashMediaFiles", { fnames: names });
  return checkMedia(core);
}
