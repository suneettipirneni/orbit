import type { CoreCollection } from "@orbit/anki-core";
import type { CollectionTransfer } from "@orbit/contracts";

function counts(text: string): [string, string] | undefined {
  const match = /([\d][\d.,\u00a0\u202f]*)\s*↑\s*([\d][\d.,\u00a0\u202f]*)\s*↓\s*$/.exec(
    text.replace(/[\u2066-\u2069]/g, ""),
  );
  if (match) return [match[1], match[2]];
}
export function transferProgress(
  core: CoreCollection,
  phase: "sync" | "upload" | "download",
  stopping: boolean,
): CollectionTransfer {
  const progress = core.invoke<{
    normalSync?: { stage: string; added: string; removed: string };
    fullSync?: { transferred: number; total: number };
  }>("LatestProgress");
  const normal = phase === "sync" ? progress.normalSync : undefined;
  const full = phase !== "sync" ? progress.fullSync : undefined;
  const added = normal && counts(normal.added),
    removed = normal && counts(normal.removed);
  const directional = added && removed ? { added, removed } : null;
  const status = normal
    ? directional
      ? normal.stage
      : [normal.stage, normal.added, normal.removed].filter(Boolean).join("\n")
    : undefined;
  return {
    phase,
    stopping,
    transferred: full?.transferred ?? 0,
    total: full?.total ?? 0,
    counts: directional,
    status: stopping
      ? "Stopping sync…"
      : status ||
        (phase === "sync"
          ? "Connecting to server…"
          : phase === "upload"
            ? "Sending collection…"
            : "Receiving collection…"),
  };
}

export function mediaTransferProgress(core: CoreCollection, stopping: boolean): CollectionTransfer {
  const { mediaSync } = core.invoke<{
    mediaSync?: { added: string; removed: string; checked: string };
  }>("LatestProgress");
  const added = mediaSync && counts(mediaSync.added),
    removed = mediaSync && counts(mediaSync.removed);
  return {
    phase: "media",
    stopping,
    transferred: 0,
    total: 0,
    status: stopping ? "Stopping sync…" : mediaSync?.checked || "Checking attachments…",
    counts: added && removed ? { added, removed } : null,
  };
}
