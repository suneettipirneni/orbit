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
      ({ scope, upload, tables }) => {
        if (res.headersSent || res.destroyed) return;
        // A request can commit more than once. Keep the broadest refresh
        // and remember any upload, even if a private write follows it.
        if (!reviewChanged(res)) res.setHeader(header, scope);
        if (tables?.length) {
          const previous = res.getHeader("Orbit-Tables");
          const names = new Set(typeof previous === "string" ? previous.split(",") : []);
          for (const name of tables) names.add(name);
          res.setHeader("Orbit-Tables", [...names].join(","));
        }
        if (upload) res.setHeader("Orbit-Sync-Activity", "1");
      },
      () => handle(req, res),
    );
  });
}

export function reviewChanged(response: ServerResponse) {
  return response.getHeader(header) === "review";
}
