import { createHash } from "node:crypto";

export const hash = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
export const digest = /^[a-f0-9]{64}$/;
export function requireThat(condition: unknown, status = 400): asserts condition {
  if (!condition) throw status;
}

// A Durable Object can be evicted between any two requests. Keep only
// pending listeners in memory. The next poll always checks SQLite first.
export class Readers {
  private waiting = new Set<() => void>();
  wake() {
    for (const resolve of this.waiting) resolve();
  }
  wait(signal: AbortSignal) {
    requireThat(this.waiting.size < 32, 429);
    return new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.waiting.delete(finish);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      const timer = setTimeout(finish, 10000);
      this.waiting.add(finish);
      signal.addEventListener("abort", finish, { once: true });
      if (signal.aborted) finish();
    });
  }
}

export async function body(request: Request, limit: number) {
  requireThat(request.body);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    requireThat(size <= limit, 413);
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
