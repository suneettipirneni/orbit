import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Finder launches the relocated app outside the test's own process tree.
export function bundleProcesses(bundle: string) {
  const prefixes = [bundle + "/", join(realpathSync(dirname(bundle)), basename(bundle)) + "/"];
  return execFileSync("ps", ["-ww", "-axo", "pid=,command="], { encoding: "utf8" })
    .split("\n")
    .flatMap((line) => {
      const match = /^\s*(\d+)\s+(.+)$/.exec(line);
      return match && prefixes.some((prefix) => match[2].startsWith(prefix))
        ? [{ pid: Number(match[1]), command: match[2] }]
        : [];
    });
}

export async function bundleExited(bundle: string, timeout: number) {
  const deadline = Date.now() + timeout;
  do {
    if (!bundleProcesses(bundle).length) return true;
    await delay(150);
  } while (Date.now() < deadline);
  return !bundleProcesses(bundle).length;
}

export async function stopTestBundle(bundle: string) {
  for (const signal of ["SIGTERM", "SIGKILL"] as const) {
    for (const { pid } of bundleProcesses(bundle)) {
      try {
        process.kill(pid, signal);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
    if (await bundleExited(bundle, 3000)) return;
  }
  throw Error("A process is still using the relocated Orbit test bundle.");
}
