import { readCounts } from "../profile/progress.ts";
import type { RelayConnection } from "../relay/types.ts";
import type { SyncPage } from "../session/types.ts";

export interface ExpoConnection {
  orbitEndpoint(): Promise<string>;
  orbitPack(hex: string): string;
  orbitUnpack(base64: string): string;
  orbitRequest(
    id: number,
    url: string,
    headers: Record<string, string>,
    body: string | null,
  ): Promise<{
    status: number;
    headers: Record<string, string>;
    body: string | Uint8Array<ArrayBuffer>;
  }>;
  cancelOrbitRequest(id: number): void;
}

let sequence = 0;

// Pass only sealed packets across the module boundary. The owner checks the
// URL against the open profile again before attaching its bearer credential.
export async function connection(db: ExpoConnection): Promise<RelayConnection> {
  return {
    url: await db.orbitEndpoint(),
    // Hermes lacks the typed-array codec on some Expo releases. Keep
    // negotiation and packet checks shared, using native byte conversion.
    codec: { encode: (hex) => db.orbitPack(hex), decode: (text) => db.orbitUnpack(text) },
    async authenticatedFetch(url, init) {
      const id = ++sequence;
      const { signal } = init;
      signal.throwIfAborted();
      const cancel = () => db.cancelOrbitRequest(id);
      signal.addEventListener("abort", cancel, { once: true });
      try {
        const { body, status, headers } = await db.orbitRequest(
          id,
          url,
          init.headers,
          init.body ?? null,
        );
        return new Response(status === 200 ? body : null, { status, headers });
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
  };
}

export async function counts(input: Promise<string>) {
  const status = readCounts(await input);
  if (!status) throw Error("Sync profile is no longer available.");
  return status;
}

// Two sessions can share an adapter while a previous request drains.
// Join that request to avoid writing twice at the same saved cursor.
export function singleStep(run: (wait: boolean, signal: AbortSignal) => Promise<SyncPage>) {
  let active: Promise<SyncPage> | undefined;
  return (wait: boolean, signal: AbortSignal) =>
    (active ??= run(wait, signal).finally(() => {
      active = undefined;
    }));
}
