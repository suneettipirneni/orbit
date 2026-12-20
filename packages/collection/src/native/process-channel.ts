import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { CommitNotice } from "@orbit/contracts";
import type { ProfileSource } from "./engine.ts";

export interface CollectionReply {
  /** Identifier for this collection reply. */
  id?: number;
  /** Event emitted by the host. */
  event?: string;
  /** Changes accepted by the collection owner. */
  committed?: CommitNotice;
  /** Failure to report for the current operation. */
  error?: string;
  /** Result returned for the current collection reply. */
  result?: unknown;
}
export interface CollectionProcess {
  /** Sends the request to the collection process. */
  send(message: object): void;
  /** Receives messages from the collection process. */
  onMessage(listener: (message: CollectionReply) => void): void;
  /** Reports a failure to the caller. */
  onError(listener: (error: Error) => void): void;
  /** Runs when the collection process terminates. */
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
