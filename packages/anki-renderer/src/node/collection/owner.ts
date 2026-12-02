import { openCollection } from "@orbit/anki-core";
import { parentPort, workerData } from "node:worker_threads";
import { collectionServices, type Services } from "./services.ts";

const port = parentPort!;
const core = openCollection(workerData.path, {
  create: workerData.create,
  allowSnapshotReaders: true,
});
const services = collectionServices(core);
port.on(
  "message",
  ({ id, method, args }: { id: number; method: keyof Services; args: unknown[] }) => {
    try {
      if (!Object.hasOwn(services, method)) throw Error("Unknown collection operation.");
      const invoke = services[method] as (...args: unknown[]) => unknown;
      port.postMessage({ id, value: invoke(...args) });
    } catch (error) {
      port.postMessage({
        id,
        error: error instanceof Error ? error.message : String(error),
        code: (error as NodeJS.ErrnoException)?.code,
      });
    } finally {
      if (method === "close") port.close();
    }
  },
);
