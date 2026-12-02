import type { Call, ExportRequest, ExportResult } from "@orbit/contracts";
import { exportWorkspaceFile } from "./workspace-export.ts";

export function exportSession(call: Call) {
  const lifetime = new AbortController();
  const check = () => lifetime.signal.throwIfAborted();
  let pending = Promise.resolve();
  async function write(options: ExportRequest) {
    check();
    const context = await call("transferContext", {});
    check();
    return exportWorkspaceFile(
      (picker) =>
        call("chooseExportPath", {
          ...picker,
          profile: context.profile,
          collectionId: context.collectionId,
        }),
      context,
      options,
      call,
      check,
      (operation) => operation(),
      (prompt) => call("confirmTransfer", prompt),
    );
  }
  return {
    save(options: ExportRequest): Promise<ExportResult> {
      const next = pending.then(() => write(options));
      pending = next.then(
        () => {},
        () => {},
      );
      return next;
    },
    close() {
      lifetime.abort(new Error("The workspace closed during export."));
      return pending;
    },
  };
}
