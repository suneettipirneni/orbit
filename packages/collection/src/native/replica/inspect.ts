import type { CoreCollection } from "@orbit/anki-core";

// Inspection is read-only, including on a fresh local profile. The native
// owner knows which tables must survive together. The host knows whether
// the key file is present and can offer the correct recovery instructions.
type ReplicaState = { state: "local" | "incomplete" } | { state: "paired"; cursor: number };

export function inspectReplica(core: CoreCollection) {
  return core.invoke<ReplicaState>("OrbitSync", { action: "inspectReplica" });
}
