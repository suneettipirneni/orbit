import { open, unlink } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export async function writeTextRecords(outputPath: string, records: Iterable<string>) {
  const file = await open(outputPath, "wx");
  try {
    await pipeline(Readable.from(records), file.createWriteStream());
  } catch (error) {
    await file.close();
    await unlink(outputPath);
    throw error;
  }
}
