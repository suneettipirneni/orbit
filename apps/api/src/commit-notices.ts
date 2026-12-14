import { createServer, type RequestListener, type ServerResponse } from "node:http";
import type { WorkspaceCall } from "@orbit/collection";

const header = "Orbit-Local-Commit";

// Browser tabs share one local collection. Attribute a commit to its own
// HTTP response, even when another request was reading during that save.
// Electron uses the collection owner's IPC events directly.
export function workspaceServer(call: WorkspaceCall, desktop: boolean, handle: RequestListener) {
  return createServer((req, res) => {
    if (desktop || !call.observeCommits || req.url !== "/api") return handle(req, res);
    call.observeCommits(
      (scope) => {
        // A request may have multiple commits. Keep the strongest hint.
        if (!res.headersSent && !res.destroyed && !reviewChanged(res)) res.setHeader(header, scope);
      },
      () => handle(req, res),
    );
  });
}

export function reviewChanged(response: ServerResponse) {
  return response.getHeader(header) === "review";
}
