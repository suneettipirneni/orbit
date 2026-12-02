import { app, dialog, type BrowserWindow } from "electron";
import { join } from "node:path";
import { exportWorkspaceFile } from "@orbit/api";
import type { Call, Commands, ExportRequest } from "@orbit/contracts";

export function desktopExport(
  window: BrowserWindow,
  context: Commands["transferContext"]["output"],
  options: ExportRequest,
  call: Call,
  check: () => void,
  protect: <T>(operation: () => Promise<T>) => Promise<T>,
  confirm: (prompt: Commands["confirmTransfer"]["input"]) => Promise<boolean>,
) {
  return exportWorkspaceFile(
    async ({ suggested, extension, label }) => {
      const choice = await dialog.showSaveDialog(window, {
        title: "Export",
        defaultPath: join(context.exportDirectory || app.getPath("documents"), suggested),
        filters: [{ name: label, extensions: [extension] }],
        properties: ["showOverwriteConfirmation", "createDirectory"],
      });
      return choice.canceled ? null : choice.filePath || null;
    },
    context,
    options,
    call,
    check,
    protect,
    confirm,
  );
}
