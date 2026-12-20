import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareDeckDatabase, type PrepareDeckDatabaseOptions } from "./deck-database.ts";
import { deckMediaNames } from "./deck-media.ts";
import { writePackageArchive } from "./write-archive.ts";
import type { DeckSelection } from "./deck-selection.ts";
import type { DeckSchedulingOptions } from "./deck-scheduling.ts";
import type { WriteCollectionPackageOptions } from "./write-collection.ts";

export type WriteDeckPackageOptions = WriteCollectionPackageOptions &
  DeckSelection &
  Partial<DeckSchedulingOptions>;

/** Stage the selection at a caller-owned path so media can be reviewed before writing. */
export async function prepareDeckPackage(options: PrepareDeckDatabaseOptions) {
  const { outputPath, outputSchema } = options;
  const { notes } = await prepareDeckDatabase(options);
  let names: ReadonlySet<string> | undefined;
  // Include template resources as well as note fields. Skip scanning for media-free exports.
  const mediaNames = () => (names ??= deckMediaNames(outputPath));
  return {
    mediaNames,
    async write(destination: string, mediaDirectory?: string) {
      const archive = await writePackageArchive(
        outputPath,
        { outputPath: destination, mediaDirectory, legacy: outputSchema === 11 },
        mediaDirectory ? mediaNames() : undefined,
      );
      return { ...archive, notes };
    },
  };
}

/** Export selected notes with all of their sibling cards to a new APKG file. */
export async function writeDeckPackage(options: WriteDeckPackageOptions) {
  const folder = await mkdtemp(join(tmpdir(), "orbit-apkg-"));
  const databasePath = join(folder, "collection.anki2");
  try {
    const staged = await prepareDeckPackage({
      ...options,
      outputSchema: options.legacy ? 11 : 18,
      outputPath: databasePath,
      withScheduling: options.withScheduling ?? false,
      withDeckConfigs: options.withDeckConfigs ?? true,
    });
    return await staged.write(options.outputPath, options.mediaDirectory);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
