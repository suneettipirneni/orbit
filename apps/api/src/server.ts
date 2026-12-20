import { randomBytes } from "node:crypto";
import type { WorkspaceCall } from "@orbit/collection";
import { createRouteContext, type ListenerOptions } from "./route-context.ts";
import { createHttpServer } from "./http.ts";

export async function listen(
  call: WorkspaceCall,
  desktop: boolean,
  openPreview?: ListenerOptions["openPreview"],
  importStaging?: string,
  exportFile?: ListenerOptions["exportFile"],
  previewLocation?: ListenerOptions["previewLocation"],
) {
  let origin = "";
  const token = randomBytes(32).toString("hex");
  const context = createRouteContext(call, desktop, () => origin, {
    openPreview,
    importStaging,
    exportFile,
    previewLocation,
  });
  const server = await createHttpServer(call, context, () => origin, token);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not start the local server.");
  origin = "http://127.0.0.1:" + address.port;
  return {
    url: origin + "/#" + token,
    openStudyFrame: context.openFrame,
    whileCollectionReadsSuspended: context.reads.whileSuspended,
    clearPreview: context.previews.clear,
    clearImports: context.imports.invalidate,
    close() {
      server.close();
      return context.close();
    },
  };
}
