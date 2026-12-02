import { Worker } from "node:worker_threads";

export type NoteIndex = Map<string, { id: string; tags: string[] }[]>;

export function noteScanner() {
  let active: Worker | undefined;
  let tail = Promise.resolve();
  let closed = false;

  function scan(path: string) {
    const result = tail.then(async () => {
      if (closed) throw Error("The workspace closed.");
      const worker = new Worker(new URL("./note-worker.ts", import.meta.url), {
        execArgv: [],
        workerData: { path },
      });
      active = worker;
      try {
        return await new Promise<NoteIndex>((resolve, reject) => {
          worker.once("message", resolve);
          worker.once("error", reject);
          worker.once("exit", (code) => reject(Error("The media scan stopped (" + code + ").")));
        });
      } finally {
        active = undefined;
      }
    });
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  return {
    scan,
    async close() {
      closed = true;
      await active?.terminate();
      await tail;
    },
  };
}
