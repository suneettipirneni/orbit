import { Worker } from "node:worker_threads";
import type { Services } from "./services.ts";

export function connectCollection(path: string, create: boolean) {
  const owner = new Worker(new URL("./owner.ts", import.meta.url), {
    workerData: { path, create },
    execArgv: [],
  });
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let sequence = 0;
  let stopped: Error | undefined;
  function fail(error: Error) {
    stopped ??= error;
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
  }
  owner.on("error", fail);
  const exited = new Promise<void>((resolve) =>
    owner.once("exit", (code) => {
      fail(Error("Anki collection closed" + (code ? " (worker exit " + code + ")." : ".")));
      resolve();
    }),
  );
  owner.on("message", ({ id, error, code, value }) => {
    const receiver = pending.get(id);
    if (!receiver) return;
    pending.delete(id);
    if (error !== undefined) receiver.reject(Object.assign(Error(error), { code }));
    else receiver.resolve(value);
  });
  function invoke<K extends keyof Services>(method: K, ...args: Parameters<Services[K]>) {
    return new Promise<ReturnType<Services[K]>>((accept, reject) => {
      if (stopped) {
        reject(stopped);
        return;
      }
      const id = ++sequence;
      pending.set(id, { resolve: (value) => accept(value as ReturnType<Services[K]>), reject });
      try {
        owner.postMessage({ id, method, args });
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  }
  return {
    invoke,
    async close() {
      try {
        if (!stopped) await invoke("close");
      } finally {
        await exited;
      }
    },
  };
}
