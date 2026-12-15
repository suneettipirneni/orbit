import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const binary =
  process.env.ORBIT_SYNC_BINARY ??
  fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
export const run = (...args: string[]) => promisify(execFile)(binary, args, { timeout: 10000 });
