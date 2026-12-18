import type { createSyncController } from "./index.ts";

type Controller = Pick<
  ReturnType<typeof createSyncController>,
  "busy" | "startAutomatic" | "startMedia" | "mediaInterval" | "prepareQuit"
>;

// The worker lives for one app session. Its collection can be replaced
// several times, including by a rollback after a failed import.
//
//   timer fires for A ---> queued behind import ---> B is open now
//                                                    |
//                           discard A's work <--------'
//
// Check identity again when the queue reaches us. Cancelling a timer
// alone cannot recall work it already handed to the queue.
export function automaticSync(
  timersEnabled: boolean,
  current: () => Controller | undefined,
  enqueue: (work: () => void) => void,
) {
  let startupPending = timersEnabled;
  let restored = false;
  let quitting = false;
  let lastCheck = Date.now();
  let startup: NodeJS.Timeout | undefined;
  let periodic: NodeJS.Timeout | undefined;

  function stopTimers() {
    startupPending = false;
    clearTimeout(startup);
    clearInterval(periodic);
  }
  function schedule(controller: Controller, work: () => void) {
    enqueue(() => {
      if (!quitting && !restored && controller === current() && !controller.busy) work();
    });
  }

  if (timersEnabled && current()) {
    periodic = setInterval(() => {
      const controller = current();
      if (!controller) return;
      schedule(controller, () => {
        const minutes = controller.mediaInterval();
        const now = Date.now();
        if (minutes && now - lastCheck < minutes * 60_000) return;
        lastCheck = now;
        if (minutes) controller.startMedia();
      });
    }, 60_000);
    periodic.unref();
  }

  return {
    libraryReady() {
      if (!startupPending) return;
      startupPending = false;
      const controller = current();
      if (!controller) return;
      // Let the first library paint before attempting an automatic sync.
      startup = setTimeout(() => schedule(controller, controller.startAutomatic), 1000);
      startup.unref();
    },
    backupRestored() {
      // A restored snapshot can be older than the server. Keep it available
      // for inspection until restart, even if another import rolls back.
      // An explicit manual sync still goes through normal authentication.
      restored = true;
      stopTimers();
    },
    afterDownload() {
      if (!quitting && !restored) current()?.startMedia();
    },
    prepareQuit() {
      quitting = true;
      stopTimers();
      // Even a restored session must drain an explicit transfer in progress.
      return current()?.prepareQuit({ allowAutomatic: !restored });
    },
    get backupOnClose() {
      return !restored;
    },
  };
}
