import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareDeckDatabase } from "./deck-database.ts";
import { deckMediaNames } from "./deck-media.ts";
import { writePackageArchive } from "./write-archive.ts";
import type { WriteCollectionPackageOptions } from "./write-collection.ts";

export type WriteDeckPackageOptions = WriteCollectionPackageOptions & {
  deckId?: number;
  selection?: { mode: "cards" | "notes"; ids: number[] };
  withScheduling?: boolean;
  withDeckConfigs?: boolean;
};

/** Export selected notes with all of their sibling cards to a new APKG file. */
export async function writeDeckPackage(options: WriteDeckPackageOptions) {
  const folder = await mkdtemp(join(tmpdir(), "orbit-apkg-"));
  const databasePath = join(folder, "collection.anki2");
  try {
    const { notes } = await prepareDeckDatabase({
      ...options,
      outputSchema: options.legacy ? 11 : 18,
      outputPath: databasePath,
      deckId: options.deckId,
      selection: options.selection,
      withScheduling: options.withScheduling ?? false,
      withDeckConfigs: options.withDeckConfigs ?? true,
    });
    const media = options.mediaDirectory ? deckMediaNames(databasePath) : undefined;
    const archive = await writePackageArchive(databasePath, options, media);
    return { ...archive, notes };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
