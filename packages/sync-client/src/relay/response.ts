// A network error can go away by itself. A relay can also explicitly
// tell us that the user or server owner needs to do something. Carry
// that reason through the transport without ever reading an error body.
//
//    503  temporary failure  -> ordinary error -> retry with backoff
//    507  no server space    -> pause          -> owner frees space
//    401  missing access     -> pause          -> owner checks device
//
// The server might have stored an earlier upload before a later request
// failed. None of these responses is an ordered decision about a grade.
// Keep the original encrypted queue until a successful replay.

import type { RecoveryReason } from "../session/types.ts";

export class RelayPause extends Error {
  readonly reason: RecoveryReason;
  constructor(message: string, reason: RecoveryReason) {
    super(message);
    this.reason = reason;
  }
}

// Even a download checks access. The relay may need to persist a device
// activity timestamp while serving a request with no changes to upload.
export function checkRelayAccess(response: Response) {
  if (response.status === 401)
    throw new RelayPause("Sync relay returned 401", { accessDenied: true });
  if (response.status === 507)
    throw new RelayPause("Sync relay has insufficient storage.", { serverStorageFull: true });
}

export function checkExchange(response: Response, checkedHistory: boolean, protocol?: number) {
  checkRelayAccess(response);
  if (checkedHistory && response.status === 412)
    throw new RelayPause("The server has a different sync history.", { historyMismatch: true });
  // An older strict relay rejects the checkpoint field with 422 on
  // either channel. Never drop the field to get around that rejection.
  if (checkedHistory && response.status === 422)
    throw new RelayPause("Incompatible Orbit Sync protocol.", { updateRequired: "server" });
  if (protocol !== undefined && response.status === 426) {
    // Protocol 2 servers returned 426 without a version header.
    const newer = Number(response.headers.get("Orbit-Protocol")) > protocol;
    throw new RelayPause("Incompatible Orbit Sync protocol.", {
      updateRequired: newer ? "app" : "server",
    });
  }
  if (!response.ok) throw Error("Sync relay returned " + response.status);
}
