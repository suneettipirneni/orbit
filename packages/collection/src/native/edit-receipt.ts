import type { CoreCollection } from "@orbit/anki-core";
import { createHash } from "node:crypto";

type Receipt = { saved: boolean; path: string | null };

// Hash the editor's original inputs in a fixed order. A note's live
// modification time or a deck's current parent may have changed since
// the first save. Neither belongs in the identity of a retry.
//
//   same ticket + same draft      -> return the original result
//   same ticket + different draft -> reject the accidental reuse
//   unknown ticket                -> check the live revision before writing
//
// The Rust owner checks again inside its lock and records success inside
// the savepoint. A lost reply can therefore be resolved with a read alone.
export function editReceipt(
  core: CoreCollection,
  id: string | undefined,
  kind: "note" | "deck",
  fields: unknown[],
) {
  if (id === undefined) return;
  const fingerprint = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  const edit = { id, kind, fingerprint };
  const status = core.invoke<Receipt & { paired: boolean; sessionReceipts?: boolean }>(
    "OrbitSync",
    {
      action: "editReceipt",
      edit,
    },
  );
  // Older native builds only accept OrbitEdit after pairing. New builds
  // can recover a lost IPC reply on the same local-only connection too.
  if (!status.paired && !status.sessionReceipts) return;
  return {
    saved: status.saved,
    path: status.path,
    commit(input: object) {
      return core.invoke<Receipt>("OrbitEdit", { edit, input });
    },
  };
}
