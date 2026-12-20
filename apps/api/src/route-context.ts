import { webStudy } from "./study/web.ts";
import { ankiAssetsDirectory } from "@orbit/anki.js/node";
import { exportSession } from "./export-session.ts";
import { batchReader } from "./batch-reader.ts";
import { collectionReads } from "./collection-reads.ts";
import { mediaUsageReader } from "./media-usage/index.ts";
import { mediaPreviews } from "./media-preview/index.ts";
import { textImportSession } from "./text-import-session.ts";
import { previewSession } from "./card-preview.ts";
import { templateFrames } from "./template-layout.ts";
import type {
  Call,
  ExportRequest,
  ExportResult,
  PreviewCursor,
  PreviewLocation,
} from "@orbit/contracts";

export interface ListenerOptions {
  /** Opens the preview view. */
  openPreview?: (id: number, cursor?: PreviewCursor, follow?: boolean) => Promise<void>;
  /** Directory holding files awaiting import. */
  importStaging?: string;
  /** Writes the selected records to the requested file. */
  exportFile?: (options: ExportRequest) => Promise<ExportResult>;
  /** Resolves the location used to preview the resource. */
  previewLocation?: (location: PreviewLocation) => void;
}

export function createRouteContext(
  call: Call,
  desktop: boolean,
  origin: () => string,
  { openPreview, importStaging, exportFile, previewLocation }: ListenerOptions,
) {
  const exports = exportSession(call);
  const saveExport = exportFile ?? exports.save;
  const imports = textImportSession(call, importStaging);
  const thumbnails = mediaPreviews(call);
  const reads = collectionReads(call);
  const batch = batchReader();
  const usageReader = mediaUsageReader(call);
  const cardFields = (id: number) =>
    reads.current(
      (path, context) => {
        if (!context.clock) throw Error("The scheduler clock is unavailable.");
        return batch.cardFields(path, id, context.clock);
      },
      { includeClock: true },
    );
  const previews = previewSession(call, cardFields, openPreview, previewLocation);
  const frames = templateFrames(async () => ({
    mediaDirectory: (await call("noteMediaContext", {})).directory,
    ankiAssetsDirectory,
    connectionOrigins: desktop
      ? (await call("cardNetworkSettings", {})).domains.map((domain) => "https://" + domain)
      : [],
  }));

  const openFrame = () => frames.open(origin());
  const web = desktop ? undefined : webStudy(call, openFrame);
  return {
    call,
    desktop,
    reads,
    batch,
    web,
    imports,
    saveExport,
    thumbnails,
    usageReader,
    cardFields,
    previews,
    canPreview: !!openPreview,
    openFrame,
    close() {
      void frames.close();
      return Promise.all([
        imports.invalidate(),
        thumbnails.close(),
        reads.close(),
        batch.close(),
        usageReader.close(),
        exports.close(),
      ]).then(() => {});
    },
  };
}

/** One session per listener. Request bodies and responses stay local to dispatch. */
export type RouteContext = Readonly<ReturnType<typeof createRouteContext>>;

/**
 * Return undefined synchronously to let the next route try. A promise claims
 * the request, including when it resolves to null or void. Keep this explicit
 * return annotation so making a handler async by accident fails type checking.
 */
export type RouteResult = Promise<unknown> | undefined;
