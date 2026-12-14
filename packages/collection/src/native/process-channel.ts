import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { ProfileSource } from "./engine.ts";

export type CommitScope = "review" | "workspace";

export interface CollectionReply {
  id?: number;
  event?: string;
  committed?: CommitScope;
  error?: string;
  result?: unknown;
}
export interface CollectionProcess {
  send(message: object): void;
  onMessage(listener: (message: CollectionReply) => void): void;
  onError(listener: (error: Error) => void): void;
  onExit(listener: (code: number) => void): void;
}

export function startNodeProcess(source: ProfileSource): CollectionProcess {
  const child = fork(
    fileURLToPath(new URL("./worker.ts", import.meta.url)),
    [JSON.stringify(source)],
    {
      execArgv: [],
      stdio: ["ignore", "inherit", "inherit", "ipc"],
      serialization: "advanced",
    },
  );
  return {
    send: (message) => child.send(message),
    onMessage: (listener) => child.on("message", (value) => listener(value as CollectionReply)),
    onError: (listener) => child.on("error", listener),
    onExit: (listener) => child.once("close", (code) => listener(code ?? 1)),
  };
}
