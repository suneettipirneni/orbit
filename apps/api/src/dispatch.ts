import { routeDeck } from "./deck-routes.ts";
import { routeBrowser } from "./browser-routes.ts";
import { routeStatistics } from "./statistics-routes.ts";
import { routeMaintenance } from "./maintenance-routes.ts";
import { routeWorkspace } from "./workspace-routes.ts";
import { routeHistory } from "./history-routes.ts";
import { routeTemplates } from "./templates-routes.ts";
import { routeTransfer } from "./transfer-routes.ts";
import { routeMedia } from "./media-routes.ts";
import { routeSync } from "./sync-routes.ts";
import { routeFiltered } from "./filtered-routes.ts";
import { routePreview } from "./preview-routes.ts";
import { routeEditor } from "./editor-routes.ts";
import { routeBatch } from "./batch-routes.ts";
import { routeStudy } from "./study/routes.ts";
import { serveRetainedAttachment } from "./retained-attachment.ts";
import type { ServerResponse } from "node:http";
import { reviewChanged } from "./commit-notices.ts";
import type { RouteContext } from "./route-context.ts";
import { isRecord, safeInteger } from "./validation.ts";

export async function dispatch(context: RouteContext, body: unknown, res: ServerResponse) {
  if (!isRecord(body) || typeof body.command !== "string") throw Error("Unsupported action.");
  const { command } = body;
  const input = isRecord(body.input) ? body.input : undefined;
  const { call, web, desktop } = context;

  // Downloads own the response stream and must bypass JSON serialization.
  if (command === "downloadRetainedAttachment") {
    if (!safeInteger(input?.cursor) || typeof input.digest !== "string")
      throw Error("Choose a retained attachment.");
    return serveRetainedAttachment(call, { cursor: input.cursor, digest: input.digest }, res);
  }

  // Preserve the review marker through the await. Only review requests
  // prepare their own next turn and notify peers instead of the originating tab.
  const review = routeStudy(web?.call ?? call, desktop, command, input);
  const routed =
    review ??
    routeDeck(context, command, input) ??
    routeBrowser(context, command, input) ??
    routeStatistics(context, command, input) ??
    routeMaintenance(context, command, input) ??
    routeWorkspace(context, command, input) ??
    routeHistory(context, command, input) ??
    routeTemplates(context, command, input) ??
    routeTransfer(context, command, input) ??
    routeMedia(context, command, input) ??
    routeSync(context, command, input) ??
    routeFiltered(context, command, input) ??
    routePreview(context, command, input) ??
    routeEditor(context, command, input) ??
    routeBatch(context, command, input);
  if (!routed) throw Error("Unsupported action.");
  const result = await routed;
  if (
    web &&
    (command === "orbitSyncStep" || command === "orbitResolveConflict") &&
    isRecord(result) &&
    result.changed &&
    result.reviewChanged !== false
  )
    web.changed();
  // A review Action prepares its own next turn. Another tab's edit
  // can invalidate that preparation before the relay is reachable.
  if (!review && reviewChanged(res)) web?.changed();
  // The review mutation wakes this tab when its receipt settles.
  // Other tabs still need the upload hint if this one goes to sleep.
  if (review && res.hasHeader("Orbit-Sync-Activity")) res.setHeader("Orbit-Sync-Activity", "peers");
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
}
