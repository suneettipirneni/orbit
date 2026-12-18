import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { delimiter, join } from "node:path";
import type { Call } from "@orbit/contracts";

export const root = fileURLToPath(new URL("../../../", import.meta.url));
export const python =
  process.env.ORBIT_STOCK_ANKI_PYTHON ??
  join(root, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");

export function startEngine(
  script: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
  onEvent?: (event: string) => void,
) {
  const child = spawn(python, ["-u", script, ...args], {
    cwd: root,
    env: {
      ...process.env,
      ...env,
      PYTHONPATH: [
        env.PYTHONPATH ?? process.env.PYTHONPATH,
        join(root, "packages/anki-renderer/test/oracle"),
      ]
        .filter(Boolean)
        .join(delimiter),
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (reason: Error) => void }
  >();
  let sequence = 0;
  let failure: Error | undefined;
  const stopRequests = (reason: Error) => {
    failure = reason;
    for (const request of pending.values()) request.reject(reason);
    pending.clear();
  };
  child.on("error", stopRequests);
  child.stdin.on("error", stopRequests);
  const closed = new Promise<number>((resolve) => {
    child.once("close", (code) => {
      stopRequests(new Error("The collection engine closed."));
      resolve(code ?? 1);
    });
  });
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    if (line.startsWith("ORBIT_EVENT ")) {
      onEvent?.(line.slice(12));
      return;
    }
    if (!line.startsWith("ORBIT_RPC ")) {
      console.error(line);
      return;
    }
    const result = JSON.parse(line.slice(10));
    const request = pending.get(result.id);
    if (!request) return;
    pending.delete(result.id);
    if ("error" in result) request.reject(new Error(result.error));
    else request.resolve(result.value);
  });

  const call: Call = (command, input) =>
    new Promise((resolve, reject) => {
      if (failure) return reject(failure);
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ id, command, input }) + "\n");
    });
  return { call, closed, close: () => child.stdin.end() };
}
