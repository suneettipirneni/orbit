import type { RecoveryReason } from "../src/session/types.ts";

// Host snapshots may carry several flags. Scheduling and publication
// consume only the single reason chosen by syncRecovery().
const reasons: RecoveryReason[] = [
  { accessDenied: true },
  { invalidPacket: 0 },
  // @ts-expect-error A healthy channel has no recovery reason.
  {},
  // @ts-expect-error A false flag cannot block an exchange.
  { serverStorageFull: false },
  // @ts-expect-error Recovery actions must be mutually exclusive.
  { historyMismatch: true, updateRequired: "server" },
];
void reasons;
