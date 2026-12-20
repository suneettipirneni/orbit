import type { CollectionReply } from "./process-channel.ts";
import { port } from "./process-port.ts";
import type { ProfileSource } from "./engine.ts";
import {
  type CommitNotice,
  validPresetOptimization,
  validBatchOptimization,
  validPresetEvaluation,
  validPresetWorkload,
  validPresetSimulation,
} from "@orbit/contracts";
import { automaticSync } from "./sync/automatic.ts";
import { openOwner } from "./owner.ts";

const source: ProfileSource = JSON.parse(process.argv.at(-1)!);
const notify = (event: string) => port.postMessage({ event });
let owner: ReturnType<typeof openOwner> | undefined = openOwner(
  source,
  source.create ?? false,
  notify,
  queueBackground,
);
let closing = false;
let preparingQuit = false;
let tail = Promise.resolve();
let optimization: { command: string; job: string; controller: AbortController } | undefined;
const automatic = automaticSync(!!source.automaticSync, () => owner?.sync.anki, queueBackground);
const controls = new Set([
  "workspacePrompt",
  "answerWorkspacePrompt",
  "syncActivity",
  "syncOverview",
  "stopMediaSync",
  "cancelSyncSignIn",
]);
function callRoute(routes: object, command: string, input: Record<string, unknown>) {
  if (!Object.hasOwn(routes, command)) throw Error("Unsupported workspace action: " + command);
  return (routes as Record<string, (input: object) => unknown>)[command](input);
}
async function dispatch(
  command: string,
  input: Record<string, unknown>,
  committed: (notice: CommitNotice) => void,
) {
  if (closing) throw Error("The collection is closing.");
  if (command === "quitWorkspace") {
    preparingQuit = true;
    await automatic.prepareQuit();
    return null;
  }
  if (preparingQuit && !controls.has(command)) throw Error("The collection is closing.");
  if (command === "resumeImportedCollection") {
    if (owner || input.profile !== source.profile)
      throw Error("The active collection changed during import.");
    owner = openOwner(source, false, notify, queueBackground);
    if (input.restoredBackup === true) automatic.backupRestored();
    notify("reload");
    return null;
  }
  const current = owner;
  if (!current) throw Error("The collection is being replaced.");
  if (Object.hasOwn(current.sync.routes, command)) {
    const result = await callRoute(current.sync.routes, command, input);
    if (
      current.replaced &&
      owner === current &&
      command === "answerWorkspacePrompt" &&
      input.direction
    ) {
      owner = undefined;
      await current.close(false);
      owner = openOwner(source, false, notify, queueBackground);
      automatic.afterDownload();
      notify("reload");
    }
    return result;
  }
  if (command === "native" && input.action === "sync") return current.sync.start();
  if (current.sync.anki?.busy) throw Error("Wait for collection sync to finish.");
  const before = current.privateRevision();
  try {
    if (command === "optimizeAllPresets") {
      if (!validBatchOptimization(input) || optimization?.job !== input.job)
        throw Error("Another optimization is in progress.");
      return await current.routes.optimizeAllPresets(input, optimization.controller.signal);
    }
    if (command === "optimizeDeckPreset") {
      if (!validPresetOptimization(input) || optimization?.job !== input.job)
        throw Error("Another optimization is in progress.");
      optimization.controller.signal.throwIfAborted();
      return await current.routes.optimizeDeckPreset(input, optimization.controller.signal);
    }
    if (command === "simulateDeckPreset" || command === "estimatePresetRetention") {
      if (!validPresetSimulation(input) || optimization?.job !== input.job)
        throw Error("Another parameter calculation is in progress.");
      return await current.routes[command](input, optimization.controller.signal);
    }
    if (command === "evaluateDeckPreset") {
      if (!validPresetEvaluation(input) || optimization?.job !== input.job)
        throw Error("Another parameter calculation is in progress.");
      return await current.routes.evaluateDeckPreset(input, optimization.controller.signal);
    }
    if (command === "presetRetentionWorkload") {
      if (!validPresetWorkload(input) || optimization?.job !== input.job)
        throw Error("Another parameter calculation is in progress.");
      return await current.routes.presetRetentionWorkload(input, optimization.controller.signal);
    }
    return await callRoute(current.routes, command, input);
  } finally {
    if (current.released) owner = undefined;
    else {
      const tables = current.takeTableChanges();
      if (before !== current.privateRevision()) tables.push("timeline");
      // Read both sources. Anki's undo signature misses some committed
      // writes, and local profiles have no Orbit journal at all.
      const scope = current.orbit?.localCommit();
      const history = current.history.update();
      // An undo-stack change without captured row keys has unknown scope.
      if (history && !scope) current.outlook.observe([]);
      // Only a journal commit creates an upload. A private timeline
      // deletion refreshes open views without interrupting the relay.
      if (scope || history || tables.length) {
        const target = scope ?? (history ? "review" : "workspace");
        committed({ scope: target, upload: !!scope, tables });
        notify(target === "workspace" ? "orbitWorkspaceRefresh" : "refresh");
        if (scope) current.orbit?.wake();
      }
    }
    if (command === "library" && owner === current) automatic.libraryReady();
  }
}
function queueBackground(work: () => unknown) {
  tail = tail
    .then(() => {
      if (!closing) work();
    })
    .catch((error) => console.error("Background collection task failed", error));
}
async function reply(message: { id: number; command: string; input: Record<string, unknown> }) {
  // Tie a local edit to its own RPC. A sync page or concurrent read must
  // never announce another command's change as its own.
  const receipt: CollectionReply = { id: message.id };
  try {
    const result = await dispatch(message.command, message.input, (notice) => {
      receipt.committed = notice;
    });
    port.postMessage({ ...receipt, result: result ?? null });
  } catch (error) {
    port.postMessage({
      ...receipt,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
port.onMessage((message) => {
  if (
    message.command === "orbitSyncStep" ||
    message.command === "orbitMediaStep" ||
    message.command === "orbitMediaConflictPage" ||
    message.command === "orbitMediaStatus"
  ) {
    // Begin at a command boundary, then release the queue before network I/O.
    queueBackground(() => void reply(message));
    return;
  }
  if (message.command === "cancelPresetOptimization") {
    if (optimization && message.input?.job === optimization.job)
      optimization.controller.abort(
        Error(
          optimization.command === "simulateDeckPreset" ||
            optimization.command === "estimatePresetRetention"
            ? "Simulation stopped."
            : optimization.command === "presetRetentionWorkload"
              ? "Workload estimate stopped."
              : optimization.command === "evaluateDeckPreset"
                ? "Evaluation stopped."
                : "Optimization stopped.",
        ),
      );
    port.postMessage({ id: message.id, result: null });
    return;
  }
  if (message.close || message.command === "quitWorkspace")
    optimization?.controller.abort(Error("The collection is closing."));
  if (message.close) {
    if (closing) return;
    closing = true;
    owner?.orbit?.close();
    // An in-flight sign-in or full transfer may be waiting on the network.
    const stopped = owner?.sync.anki?.shutdown();
    tail = tail.then(async () => {
      try {
        await stopped;
        await owner?.close(automatic.backupOnClose);
      } catch (error) {
        console.error("Could not close the collection", error);
        process.exitCode = 1;
      } finally {
        port.close();
      }
    });
  } else if (
    (message.command === "optimizeAllPresets" && validBatchOptimization(message.input)) ||
    (message.command === "optimizeDeckPreset" && validPresetOptimization(message.input)) ||
    (message.command === "evaluateDeckPreset" && validPresetEvaluation(message.input)) ||
    (message.command === "presetRetentionWorkload" && validPresetWorkload(message.input)) ||
    ((message.command === "simulateDeckPreset" || message.command === "estimatePresetRetention") &&
      validPresetSimulation(message.input))
  ) {
    if (optimization) {
      port.postMessage({ id: message.id, error: "Another optimization is in progress." });
      return;
    }
    optimization = {
      command: message.command,
      job: message.input.job,
      controller: new AbortController(),
    };
    tail = tail
      .then(() => reply(message))
      .finally(() => {
        optimization = undefined;
      });
  } else if (
    (owner?.sync.anki?.busy || preparingQuit) &&
    (controls.has(message.command) || message.command === "quitWorkspace")
  ) {
    // Cancellation and progress must be reachable while the current RPC awaits the backend.
    void reply(message);
  } else {
    tail = tail.then(() => reply(message));
  }
});
notify("ready");
