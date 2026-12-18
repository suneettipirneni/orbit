// SwiftPM has no React Native runtime. Use the Expo adapter here and carry
// its module calls over the existing disposable loopback fixture. Only
// Swift can attach credentials, open a profile or commit a packet.
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  createExpoAdapter,
  installExpoSnapshot,
  type ExpoSyncModule,
  type ExpoSnapshot,
} from "../../../packages/sync-client/src/expo/index.ts";

function session() {
  type Message = { method: string; args: unknown[] };
  let output = Promise.withResolvers<Message>();
  let input: PromiseWithResolvers<unknown> | undefined;
  let tail = Promise.resolve();
  // The client may prefetch while applying. Queue calls to the same
  // fixture so a result can only resolve the call that produced it.
  function call<T>(method: string, ...args: unknown[]): Promise<T> {
    const result = tail.then(() => {
      input = Promise.withResolvers();
      output.resolve({ method, args });
      return input.promise as Promise<T>;
    });
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  const db: ExpoSyncModule & ExpoSnapshot = {
    orbitPack: (hex) => Buffer.from(hex, "hex").toString("base64"),
    orbitUnpack: (text) => Buffer.from(text, "base64").toString("hex"),
    orbitEndpoint: () => call("endpoint"),
    orbitLocalStatus: () => call("status"),
    orbitPending: (...args) => call("pending", ...args),
    orbitApply: (entries) => call("apply", entries),
    orbitMediaStatus: () => call("mediaStatus"),
    orbitMediaPlan: () => call("plan"),
    orbitMediaApply: (...args) => call("mediaApply", ...args),
    orbitMediaPreview: (...args) => call("preview", ...args),
    orbitMediaSeed: (id, bytes) => call("seed", id, bytes && Buffer.from(bytes).toString("base64")),
    async orbitRequest(...args) {
      const response = await call<
        Awaited<ReturnType<ExpoSyncModule["orbitRequest"]>> & { binary?: string }
      >("request", ...args);
      if (response.binary) response.body = Uint8Array.from(Buffer.from(response.binary, "base64"));
      return response;
    },
    cancelOrbitRequest() {},
    addListener() {
      throw Error("The fixture controls each step explicitly.");
    },
    prepareOrbitSnapshot: async (_, plan) => plan,
    orbitSnapshotRequest: (...args) => call("probe", ...args),
    orbitSnapshotPending: (id) => call("recovery", id),
    orbitSnapshotStatus: (id) => call("snapshotStatus", id),
    orbitSnapshotApply: (...args) => call("snapshotApply", ...args),
    finishOrbitSnapshot: (...args) => call("finish", ...args),
  };
  const collection = createExpoAdapter(db);
  return async (message: { channel?: string; wait: boolean; plan?: string; value?: unknown }) => {
    if (message.channel) {
      assert(!input);
      const channel = message.channel === "collection" ? collection : collection.media!;
      const task = message.plan
        ? installExpoSnapshot(db, "pair", message.plan)
        : channel.step(message.wait, AbortSignal.timeout(60000));
      void task.then(
        (page) => output.resolve({ method: "done", args: [page] }),
        (error) => output.resolve({ method: "error", args: [String(error)] }),
      );
    } else {
      assert(input);
      input.resolve(message.value);
      input = undefined;
    }
    const next = await output.promise;
    output = Promise.withResolvers<Message>();
    return next;
  };
}

export function swiftClients() {
  const clients = new Map<string, ReturnType<typeof session>>();
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const message = JSON.parse(Buffer.concat(chunks).toString());
    const client = clients.get(message.id) ?? session();
    clients.set(message.id, client);
    res
      .writeHead(200, { "Cache-Control": "no-store", "Content-Type": "application/json" })
      .end(JSON.stringify(await client(message)));
  };
}
