import { isRecord, safeInteger } from "./validation.ts";
import { startCardFrameServer } from "@orbit/anki-renderer/node";
import type { LayoutChange, LayoutPreview } from "@orbit/contracts";

export function validLayout(value: unknown): value is LayoutChange {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<LayoutChange>;
  return (
    Number.isSafeInteger(v.modelId) &&
    Number(v.modelId) > 0 &&
    typeof v.revision === "string" &&
    /^[0-9a-f]{64}$/.test(v.revision) &&
    typeof v.css === "string" &&
    Array.isArray(v.templates) &&
    v.templates.length > 0 &&
    (v.templateOrder === undefined ||
      (Array.isArray(v.templateOrder) &&
        v.templateOrder.length === v.templates.length &&
        v.templateOrder.every((i) => i === null || (Number.isSafeInteger(i) && i >= 0)))) &&
    (v.confirmedRemovalCounts === undefined ||
      (Array.isArray(v.confirmedRemovalCounts) &&
        v.confirmedRemovalCounts.every((n) => Number.isSafeInteger(n) && n >= 0))) &&
    v.templates.every(
      (t) =>
        t &&
        typeof t.name === "string" &&
        typeof t.front === "string" &&
        typeof t.back === "string" &&
        (t.targetDeckId == null ||
          (typeof t.targetDeckId === "string" &&
            /^[1-9]\d{0,18}$/.test(t.targetDeckId) &&
            BigInt(t.targetDeckId) <= 9223372036854775807n)) &&
        (t.browser === undefined ||
          (t.browser !== null &&
            typeof t.browser === "object" &&
            typeof t.browser.front === "string" &&
            typeof t.browser.back === "string" &&
            typeof t.browser.font === "string" &&
            Number.isInteger(t.browser.size) &&
            t.browser.size >= 0 &&
            t.browser.size <= 0xffffffff)),
    )
  );
}
export function validPreview(v: unknown): v is LayoutPreview {
  return (
    isRecord(v) &&
    validLayout(v) &&
    safeInteger(v.index) &&
    v.index >= 0 &&
    v.index < v.templates.length &&
    safeInteger(v.ordinal) &&
    v.ordinal >= 0 &&
    safeInteger(v.noteId) &&
    (v.side === "question" || v.side === "answer") &&
    Array.isArray(v.values) &&
    v.values.every((t) => typeof t === "string") &&
    typeof v.tags === "string" &&
    typeof v.typedAnswer === "string"
  );
}

export function templateFrames(
  getAssets: () => Promise<{
    mediaDirectory: string;
    ankiAssetsDirectory: string;
    connectionOrigins?: string[];
  }>,
) {
  let active:
    | {
        directory: string;
        policy: string;
        server: Awaited<ReturnType<typeof startCardFrameServer>>;
      }
    | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  let closed = false;
  async function open(parentOrigin: string) {
    if (closed) throw new Error("The workspace closed.");
    const assets = await getAssets();
    const policy = JSON.stringify(assets.connectionOrigins ?? []);
    if (active?.directory === assets.mediaDirectory && active.policy === policy)
      return active.server.frameUrl;
    await active?.server.close();
    active = undefined;
    const server = await startCardFrameServer({
      ...assets,
      parentOrigin,
      mediaAvailable: async () => (await getAssets()).mediaDirectory === assets.mediaDirectory,
    });
    if (closed) {
      await server.close();
      throw new Error("The workspace closed.");
    }
    active = { directory: assets.mediaDirectory, policy, server };
    return server.frameUrl;
  }
  return {
    open(origin: string) {
      const next = tail.then(() => open(origin));
      tail = next.catch(() => {});
      return next;
    },
    close() {
      closed = true;
      return tail.then(() => active?.server.close());
    },
  };
}
