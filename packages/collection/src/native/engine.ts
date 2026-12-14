import { startNodeProcess } from "./process-channel.ts";
import type { Call } from "@orbit/contracts";

export interface ProfileSource {
  databasePath: string;
  profile: string;
  language?: string;
  create?: boolean;
  automaticSync?: boolean;
}

export function startWorkspaceEngine(
  source: ProfileSource,
  notify?: (event: string) => void,
  launch = startNodeProcess,
) {
  const worker = launch(source);
  let sequence = 0;
  let syncActivity = 0;
  let closing = false;
  let stopped: Error | undefined;
  const pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  let signalReady!: () => void;
  let failStartup!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    signalReady = resolve;
    failStartup = reject;
  });
  const closed = new Promise<number>((resolve) => {
    worker.onExit((code) => {
      stopped ??= Error("The collection owner closed.");
      failStartup(stopped);
      for (const p of pending.values()) p.reject(stopped);
      pending.clear();
      resolve(code);
    });
  });
  worker.onError((error) => {
    stopped = error;
    failStartup(error);
  });
  worker.onMessage((m) => {
    if (m.event) {
      if (m.event === "ready") signalReady();
      if (m.event === "syncActivity") syncActivity++;
      notify?.(m.event);
      return;
    }
    if (m.id === undefined) return;
    const request = pending.get(m.id);
    if (!request) return;
    pending.delete(m.id);
    if (m.error) request.reject(Error(m.error));
    else request.resolve(m.result);
  });
  function close() {
    if (stopped || closing) return;
    closing = true;
    worker.send({ close: true });
  }
  const call: Call = async (command, input) => {
    await ready;
    if (closing || stopped) throw stopped ?? Error("The collection is closing.");

    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, {
        resolve: (value) => {
          if (command === "quitWorkspace") close();
          resolve(value);
        },
        reject,
      });
      try {
        worker.send({ id, command, input });
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });
  };
  // Browser hosts do not receive Electron events. Let the local API
  // detect an outbox wake during a command without another owner call.
  return { call: Object.assign(call, { syncActivity: () => syncActivity }), ready, closed, close };
}
