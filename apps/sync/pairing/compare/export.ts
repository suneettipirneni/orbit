// Do not install into the proposed seed. Prepare a private package for
// the ordinary deck import dialog. The caller can choose a different
// seed or stop entirely, without opening either original for writing.

import { link, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { prepareComparisonPackage } from "@orbit/collection/native/replica";
import { checkName } from "../format.ts";
import { fingerprint, type inventory } from "./files.ts";

export interface ExportRequest {
  /** Opaque value identifying the current operation. */
  token: string;
  /** Result returned by the operation. */
  output: string;
}

type Files = Awaited<ReturnType<typeof inventory>>;

export async function planPackage(
  databasePath: string,
  ids: number[],
  first: Files,
  second: Files,
) {
  const directory = dirname(databasePath);
  const media = { referenced: 0, missing: 0, conflicting: 0 };
  const staged = await prepareComparisonPackage(
    databasePath,
    join(directory, "selected.sqlite"),
    ids,
  );
  for (const name of staged?.mediaNames() ?? []) {
    checkName(name);
    const key = name.normalize("NFC").toLowerCase();
    const previous = first.files.get(key);
    const next = second.files.get(key);
    if (!next) media.missing++;
    else if (previous && previous !== next) media.conflicting++;
    media.referenced++;
  }
  return { staged, directory, media, first, second };
}

async function destination(output: string, originals: Files[]) {
  if (!output.endsWith(".apkg")) throw Error("Choose a new .apkg filename.");
  const folder = await realpath(dirname(output));
  for (const { directory } of originals) {
    const root = await realpath(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (root && (folder === root || folder.startsWith(root + sep)))
      throw Error("Choose an output outside both media directories.");
  }
  return folder;
}

// Publish with a hard link only after verifying the package counts.
// This cannot overwrite a prior export, even if another process creates
// the destination between the preview and the end of compression.
export async function exportUnique(
  output: string,
  { staged, directory, media, first, second }: Awaited<ReturnType<typeof planPackage>>,
  expected: { notes: number; cards: number; reviews: number },
) {
  if (!staged || !expected.notes) throw Error("No unambiguous new notes to export.");
  if (media.missing)
    throw Error("The second library is missing referenced media. Repair it first.");
  if (media.conflicting) throw Error("Resolve the referenced media filename collision first.");
  const mediaDirectory = join(directory, "media");
  await mkdir(mediaDirectory, { mode: 0o700 });
  for (const name of staged.mediaNames()) {
    const key = name.normalize("NFC").toLowerCase();
    const source = join(second.directory, second.originals.get(key)!);
    const hash = await fingerprint(source, join(mediaDirectory, name));
    if (hash !== second.files.get(key)) throw Error("Media changed. Preview both libraries again.");
  }

  const folder = await destination(output, [first, second]);
  const stage = await mkdtemp(join(folder, ".orbit-comparison-"));
  try {
    const outputPath = join(stage, "unique.apkg");
    const { counts, mediaFiles } = await staged.write(outputPath, mediaDirectory);
    if (
      counts.notes !== expected.notes ||
      counts.cards !== expected.cards ||
      counts.reviews !== expected.reviews ||
      mediaFiles !== media.referenced
    )
      throw Error("The package differs from the reviewed selection. No output was published.");
    await link(outputPath, output);
    return { ...expected, mediaFiles };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
