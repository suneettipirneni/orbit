import { mkdtemp } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";

/** Compact a closed, private snapshot on disk. Its export folder owns the output. */
export async function compactSnapshot(source: string) {
  const folder = await mkdtemp(join(dirname(source), "compact-"));
  await new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL("./compact-worker.ts", import.meta.url), {
      workerData: { source, folder },
      execArgv: [],
    });
    worker.once("message", () => resolve());
    worker.once("error", reject);
    worker.once("exit", (code) => reject(Error("Collection compaction stopped (" + code + ").")));
  });
  return join(folder, "compact.sqlite");
}
