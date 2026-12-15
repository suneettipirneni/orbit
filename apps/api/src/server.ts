import { validOperationTicket } from "./operation-ticket.ts";
import { routeStudy } from "./study/routes.ts";
import { webStudy } from "./study/web.ts";
import { validBrowserToggle } from "@orbit/contracts";
import {
  hourlyPeriods,
  isStockNoteType,
  validDeckArt,
  validPresetChange,
  validPresetOptimization,
  validBatchOptimization,
  validPresetEvaluation,
  validPresetWorkload,
  validPresetSimulation,
  validTagCatalogAction,
  validSidebarSearch,
} from "@orbit/contracts";
import { validStudyPreferences } from "@orbit/contracts";
import { ankiAssetsDirectory } from "@orbit/anki-renderer/node";
import { browserRowRange, validBrowserSort } from "./browser-row-range.ts";
import { exportSession } from "./export-session.ts";
import { catalogExamples } from "./type-catalog.ts";
import { batchReader } from "./batch-reader.ts";
import { readNoteGridPage } from "@orbit/collection/note-grid-page";
import { readBrowserCards, readCardGridPage } from "@orbit/collection/card-grid-page";
import { collectionReads } from "./collection-reads.ts";
import { mediaUsageReader } from "./media-usage/index.ts";
import { mediaPreviews } from "./media-preview/index.ts";
import { addMedia } from "./media-addition.ts";
import { replaceMedia } from "./media-replacement.ts";
import { listMedia } from "./media-inventory.ts";
import { textImportSession } from "./text-import-session.ts";
import { inspectProfileBackup } from "./inspect-backup.ts";
import { listProfileBackups } from "./profile-backups.ts";
import { validDeckLimits } from "./deck-limits.ts";
import { previewSession, validPreviewSearch } from "./card-preview.ts";
import { validStudyChoice } from "./custom-study.ts";
import { validSchedule } from "./card-schedule.ts";
import { readFieldTypes } from "@orbit/collection/field-types";
import { readBrowserFilterValues } from "@orbit/collection/browser-filter-values";
import { validFieldChange } from "./note-fields.ts";
import { templateFrames, validLayout, validPreview } from "./template-layout.ts";
import { validImportOptions, validImportToken } from "./text-import.ts";
import { validExport } from "./export.ts";
import { validFilteredDraft } from "./filtered-deck.ts";
import { noteImage } from "./note-image.ts";
import { reviewMediaReady } from "./collection-media.ts";
import { copyRetainedAttachment, serveRetainedAttachment } from "./retained-attachment.ts";
import { serveNoteMedia } from "./note-media.ts";
import { workspaceServer, reviewChanged } from "./commit-notices.ts";
import { randomBytes } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { root, type WorkspaceCall } from "@orbit/collection";
import {
  validBackupSettings,
  validSyncSettings,
  validDeckPackageOptions,
  cardScopes,
  nativeActions,
  schedulingActions,
  type EditTarget,
  type ExportRequest,
  type ExportResult,
  type PreviewCursor,
  type PreviewLocation,
  type SavedSearch,
  type NativeAction,
} from "@orbit/contracts";

function validSavedSearch(value: unknown): value is SavedSearch {
  return (
    !!value &&
    typeof value === "object" &&
    "name" in value &&
    typeof value.name === "string" &&
    "query" in value &&
    typeof value.query === "string"
  );
}

function validCardIds(input: unknown): input is number[] {
  return (
    Array.isArray(input) &&
    input.length > 0 &&
    input.every((id) => Number.isSafeInteger(id) && id > 0)
  );
}
function tagSelection(input?: { cardIds?: unknown; noteIds?: unknown }) {
  if (input?.noteIds === undefined && validCardIds(input?.cardIds))
    return { cardIds: input.cardIds };
  if (input?.cardIds === undefined && validCardIds(input?.noteIds))
    return { noteIds: input.noteIds };
}

export async function listen(
  call: WorkspaceCall,
  desktop: boolean,
  openPreview?: (id: number, cursor?: PreviewCursor, follow?: boolean) => Promise<void>,
  importStaging?: string,
  exportFile?: (options: ExportRequest) => Promise<ExportResult>,
  previewLocation?: (location: PreviewLocation) => void,
) {
  const exports = exportSession(call);
  const saveExport = exportFile ?? exports.save;
  const imports = textImportSession(call, importStaging);
  const thumbnails = mediaPreviews(call);
  const reads = collectionReads(call);
  const batch = batchReader();
  function creationOptions(target?: EditTarget) {
    return reads.current(
      (path, context) => batch.creationOptions(path, context.previousNotes, target),
      { includePreviousNotes: true, includeRevision: true },
    );
  }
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
  const token = randomBytes(32).toString("hex");
  const assets = new Map([
    ["/", ["index.html", "text/html; charset=utf-8"]],
    ["/review-summary", ["index.html", "text/html; charset=utf-8"]],
    ["/icon.svg", ["icon.svg", "image/svg+xml"]],
    ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
    ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ]);
  const buildAssets = join(root, "apps/web/dist/assets");
  for (const name of await readdir(buildAssets).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  })) {
    if (/^[\w-]+\.js$/.test(name))
      assets.set("/assets/" + name, ["assets/" + name, "text/javascript; charset=utf-8"]);
  }
  let origin = "";
  const web = desktop ? undefined : webStudy(call, () => frames.open(origin));
  const study = web?.call ?? call;
  const server = workspaceServer(call, desktop, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; media-src 'self' blob:; frame-src http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'",
    );
    const fail = (status: number, error: string) => {
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error }));
    };
    if ("http://" + req.headers.host !== origin) return fail(403, "Invalid host.");
    const asset =
      desktop &&
      /^\/(study-review|card-preview\/[1-9]\d*|review-info\/(current|previous))$/.test(
        req.url?.split("?", 1)[0] ?? "",
      )
        ? assets.get("/")
        : assets.get(req.url ?? "");
    try {
      if (req.method === "GET" && asset) {
        const body = await readFile(join(root, "apps/web/dist", asset[0]));
        // Only content-hashed build chunks are shared between Orbit windows.
        if (/^assets\/[\w-]+-[\w-]{8}\.js$/.test(asset[0]))
          res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
        res.writeHead(200, { "Content-Type": asset[1] }).end(body);
        return;
      }
      const url = new URL(req.url ?? "/", origin);
      const media = url.pathname === "/note-media";
      if (!media && (req.method !== "POST" || req.url !== "/api")) return fail(404, "Not found.");
      if (
        req.headers.authorization !== "Bearer " + token ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return fail(403, "Open the link from the Orbit launcher.");
      if (media) {
        await serveNoteMedia(call, url.searchParams.get("name") ?? "", req, res);
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16 * 1024 * 1024) return fail(413, "Request too large.");
        chunks.push(chunk);
      }
      const { command, input } = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      // The browser only needs a wake hint. Concurrent requests may see
      // the same event, so never infer a count or a receipt from this bit.
      const activity =
        !desktop && typeof command === "string" && !command.startsWith("orbit")
          ? call.syncActivity?.()
          : undefined;
      const review = routeStudy(study, desktop, command, input);
      let result;
      if (review) result = await review;
      else if (
        command === "timeMachine" &&
        (input?.setId === undefined || typeof input?.setId === "string")
      )
        result = await call(command, { setId: input?.setId });
      else if (command === "studySets" || command === "studyPatchPreview")
        result = await call(command, {});
      else if (
        (command === "editStudySet" ||
          command === "studySetCards" ||
          command === "compareTime" ||
          command === "changeHistory" ||
          command === "clearTimeMachine") &&
        typeof input?.collectionId === "string"
      )
        result = await call(command, input);
      else if (command === "decideStudyPatch" && typeof input?.token === "string")
        result = await call(command, input);
      else if (
        command === "cloneType" &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0 &&
        typeof input.name === "string"
      )
        result = await call(command, input);
      else if (
        command === "createStockType" &&
        isStockNoteType(input?.kind) &&
        typeof input.name === "string"
      )
        result = await call(command, input);
      else if (
        desktop &&
        command === "saveStudyPreferences" &&
        typeof input?.profile === "string" &&
        validStudyPreferences(input.previous) &&
        validStudyPreferences(input.settings)
      )
        result = await call(command, input);
      else if (
        command === "browserSearchHistory" &&
        typeof input?.profile === "string" &&
        (input.query === undefined || typeof input.query === "string")
      )
        result = await call(command, input);
      else if (desktop && command === "cardNetworkSettings") result = await call(command, {});
      else if (
        desktop &&
        command === "saveCardNetworkSettings" &&
        typeof input?.profile === "string" &&
        Array.isArray(input.previous) &&
        Array.isArray(input.domains)
      )
        result = await call(command, input);
      else if (desktop && command === "customScheduling") result = await call(command, {});
      else if (
        desktop &&
        command === "saveCustomScheduling" &&
        typeof input?.profile === "string" &&
        typeof input.previous === "string" &&
        typeof input.source === "string" &&
        input.source.length <= 200000
      )
        result = await call(command, input);
      else if (desktop && command === "studyPreferences") result = await call(command, {});
      else if (desktop && command === "workspacePrompt") result = await call(command, {});
      else if (
        desktop &&
        command === "answerWorkspacePrompt" &&
        validOperationTicket(input?.ticket) &&
        typeof input.accepted === "boolean" &&
        (input.options === undefined || validDeckPackageOptions(input.options)) &&
        (input.direction === undefined ||
          (input.accepted &&
            input.options === undefined &&
            (input.direction === "upload" || input.direction === "download")))
      ) {
        const answer = () =>
          call("answerWorkspacePrompt", {
            ticket: input.ticket,
            accepted: input.accepted,
            options: input.options,
            direction: input.direction,
          });
        if (input.direction)
          await reads.whileSuspended(async () => {
            await answer();
          });
        else await answer();
        result = null;
      } else if (command === "typeCatalog")
        result = await reads.current(
          async (path) => catalogExamples(await batch.catalog(path), call),
          { includeRevision: true },
        );
      else if (command === "browserSelection" && tagSelection(input))
        result = await reads.current((path) => batch.selection(path, tagSelection(input)!));
      else if (
        (command === "latexSettings" ||
          command === "previewDeleteType" ||
          command === "previewRestoreType") &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0
      )
        result = await call(command, { modelId: input.modelId });
      else if (
        command === "saveLatexSettings" &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0 &&
        typeof input.revision === "string" &&
        /^[a-f0-9]{64}$/.test(input.revision) &&
        typeof input.header === "string" &&
        typeof input.footer === "string" &&
        typeof input.svg === "boolean"
      )
        result = await call(command, input);
      else if (command === "fieldTypes") result = await reads.current(readFieldTypes);
      else if (command === "saveFields" && validFieldChange(input))
        result = await call(command, input);
      else if (
        command === "previewFace" &&
        Number.isSafeInteger(input?.cardId) &&
        input.cardId > 0 &&
        ["question", "answer"].includes(input.side) &&
        typeof input.typedAnswer === "string"
      )
        result = await call(command, {
          cardId: input.cardId,
          side: input.side,
          typedAnswer: input.typedAnswer,
          ...(input.includeAnswer === true && { includeAnswer: true }),
        });
      else if (command === "templateFrame") result = await frames.open(origin);
      else if (
        (command === "templateLayout" || command === "fieldDefinition") &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0
      )
        result =
          command === "fieldDefinition"
            ? await reads.current((path) => batch.fieldDefinition(path, input.modelId))
            : await reads.current((path) => batch.templateLayout(path, input.modelId));
      else if (command === "saveLayout" && validLayout(input)) result = await call(command, input);
      else if (command === "previewLayout" && validPreview(input))
        result = await call(command, input);
      else if (command === "library") result = { ...(await call("library", {})), desktop };
      else if (
        desktop &&
        command === "importRows" &&
        validImportToken(input?.token) &&
        typeof input.group === "string" &&
        Number.isSafeInteger(input.offset) &&
        input.offset >= 0
      )
        result = await imports.rows({
          token: input.token,
          group: input.group,
          offset: input.offset,
        });
      else if (desktop && command === "listMedia" && typeof input?.profile === "string")
        result = await listMedia(call, input.profile);
      else if (desktop && command === "addMedia" && typeof input?.profile === "string")
        result = await addMedia(call, input.profile);
      else if (
        desktop &&
        command === "mediaThumbnail" &&
        typeof input?.profile === "string" &&
        typeof input.name === "string"
      )
        result = await thumbnails.get(input.profile, input.name);
      else if (
        desktop &&
        command === "mediaUsage" &&
        typeof input?.profile === "string" &&
        typeof input.name === "string"
      )
        result = await reads.run(() => usageReader.get(input.profile, input.name));
      else if (
        desktop &&
        command === "replaceMedia" &&
        typeof input?.profile === "string" &&
        typeof input.name === "string" &&
        typeof input.version === "string"
      )
        result = await replaceMedia(call, {
          profile: input.profile,
          name: input.name,
          version: input.version,
        });
      else if (desktop && command === "chooseImport") result = await imports.choose();
      else if (desktop && validImportToken(input?.token) && command === "discardImport")
        result = await imports.discard(input.token);
      else if (
        desktop &&
        validImportToken(input?.token) &&
        command === "parseImport" &&
        [0, 1, 2, 3, 4, 5].includes(input.delimiter)
      )
        result = await imports.parse(input.token, input.delimiter);
      else if (
        desktop &&
        validImportToken(input?.token) &&
        command === "commitImport" &&
        validImportOptions(input.options)
      )
        result = await imports.commit(input.token, input.options);
      else if (desktop && command === "exportFile" && validExport(input))
        result = await saveExport(input);
      else if (command === "reviewMediaReady" && Array.isArray(input?.names))
        result = await reviewMediaReady(call, input.names);
      // Desktop changes this preference via the primary window's IPC
      // bridge. Web tabs share the local collection owner's persisted flag.
      else if (
        !desktop &&
        command === "orbitPause" &&
        (input?.paused === undefined || typeof input.paused === "boolean")
      )
        result = await call("orbitPause", { paused: input?.paused });
      else if (
        command === "orbitUploadStatus" &&
        typeof input?.operationId === "string" &&
        /^[a-f0-9]{24}$/.test(input.operationId)
      )
        result = await call(command, { operationId: input.operationId });
      else if (
        command === "orbitMediaConflictPage" &&
        (input?.name === undefined || typeof input.name === "string") &&
        (input?.before === null || (Number.isSafeInteger(input?.before) && input.before > 0))
      )
        result = await call(command, { before: input.before, name: input.name });
      else if (command === "copyRetainedAttachment")
        result = await copyRetainedAttachment(call, input);
      else if (command === "downloadRetainedAttachment") {
        await serveRetainedAttachment(call, input, res);
        return;
      } else if (command === "orbitLocalStatus" || command === "orbitMediaStatus")
        result = await call(command, {});
      else if (
        command === "orbitConflictPage" &&
        (input?.before === null || (Number.isSafeInteger(input?.before) && input.before > 0)) &&
        (input.cardId === undefined || (Number.isSafeInteger(input.cardId) && input.cardId > 0))
      )
        result = await call(command, { before: input.before, cardId: input.cardId });
      else if (
        command === "orbitResolveConflict" &&
        typeof input?.id === "string" &&
        /^[a-f0-9]{24}$/.test(input.id) &&
        typeof input.version === "string" &&
        /^[a-f0-9]{64}$/.test(input.version) &&
        (input.choice === "keep" || input.choice === "restore")
      )
        result = await call(command, {
          id: input.id,
          version: input.version,
          choice: input.choice,
        });
      else if (
        (command === "orbitSyncStep" || command === "orbitMediaStep") &&
        typeof input?.wait === "boolean"
      )
        result = await call(command, { wait: input.wait });
      else if (
        desktop &&
        (command === "checkSyncStatus" ||
          command === "syncOverview" ||
          command === "syncActivity" ||
          command === "registerAnkiWeb" ||
          command === "mediaCheck" ||
          command === "restoreMediaTrash" ||
          command === "repairDatabase" ||
          command === "emptyCardCheck")
      )
        result = await call(command, {});
      else if (
        desktop &&
        (command === "stopMediaSync" || command === "cancelSyncSignIn") &&
        validOperationTicket(input?.ticket)
      )
        result = await call(command, { ticket: input.ticket });
      else if (
        desktop &&
        command === "signInToSync" &&
        validOperationTicket(input?.ticket) &&
        typeof input?.profile === "string" &&
        typeof input.version === "string" &&
        /^[a-f0-9]{64}$/.test(input.version) &&
        typeof input.username === "string" &&
        input.username.trim() &&
        typeof input.password === "string" &&
        input.password.length
      )
        result = await call(command, {
          ticket: input.ticket,
          profile: input.profile,
          version: input.version,
          username: input.username,
          password: input.password,
        });
      else if (
        desktop &&
        (command === "saveSyncSettings" || command === "disconnectSyncAccount") &&
        typeof input?.profile === "string" &&
        typeof input.version === "string" &&
        /^[a-f0-9]{64}$/.test(input.version) &&
        (command === "disconnectSyncAccount" ||
          (validSyncSettings(input.settings) && typeof input.fullSync === "boolean"))
      )
        result = await call(command, input);
      else if (
        desktop &&
        command === "deleteEmptyCards" &&
        validOperationTicket(input?.ticket) &&
        typeof input.keepNotes === "boolean"
      )
        result = await call(command, { ticket: input.ticket, keepNotes: input.keepNotes });
      else if (desktop && command === "undoEmptyCardCleanup" && validOperationTicket(input?.ticket))
        result = await call(command, { ticket: input.ticket });
      else if (command === "checkFields") result = await reads.current(batch.checkFields);
      else if (
        command === "findDuplicates" &&
        typeof input?.field === "string" &&
        (input.query === undefined || typeof input.query === "string")
      ) {
        const query = input.query?.trim();
        result = await reads.current(
          async (path) => {
            const ids = query
              ? await call("browserMatchIds", { query, mode: "notes", scope: "all" })
              : undefined;
            return batch.findDuplicates(path, input.field, ids);
          },
          query ? { includeRevision: true } : {},
        );
      } else if (
        desktop &&
        command === "trashUnused" &&
        Array.isArray(input?.ids) &&
        input.ids.length &&
        input.ids.every((id: unknown) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id))
      )
        result = await call(command, { ids: input.ids });
      else if (desktop && command === "listBackups") result = await listProfileBackups(call);
      else if (desktop && (command === "createBackup" || command === "backupFolder"))
        result = await call(command, {});
      else if (
        desktop &&
        command === "saveBackupSettings" &&
        typeof input?.profile === "string" &&
        validBackupSettings(input.previous) &&
        validBackupSettings(input.settings)
      )
        result = await call(command, {
          profile: input.profile,
          settings: input.settings,
          previous: input.previous,
        });
      else if (
        desktop &&
        (command === "inspectBackup" || command === "restoreBackup") &&
        typeof input?.id === "string" &&
        /^[a-f0-9]{64}$/.test(input.id)
      )
        result =
          command === "inspectBackup"
            ? await inspectProfileBackup(call, input.id)
            : await call("restoreBackup", { id: input.id });
      else if (
        command === "filteredOptions" &&
        Number.isSafeInteger(input?.deckId) &&
        input.deckId >= 0
      )
        result = await call(command, { deckId: input.deckId });
      else if (command === "previewFilter" && validFilteredDraft(input))
        result = await reads.current((path) => batch.previewFilter(path, input), {
          includeRevision: true,
        });
      else if (command === "buildFilter" && validFilteredDraft(input))
        result = await call(command, input);
      else if (
        command === "manageFilter" &&
        Number.isSafeInteger(input?.deckId) &&
        input.deckId > 0 &&
        ["empty", "rebuild"].includes(input.action)
      )
        result = await call(command, { deckId: input.deckId, action: input.action });
      else if (
        command === "hourlyReviews" &&
        typeof input?.search === "string" &&
        hourlyPeriods.includes(input.days)
      )
        result = await call(command, { search: input.search, days: input.days });
      else if (
        command === "distributionCardSearch" &&
        typeof input?.search === "string" &&
        ["ease", "difficulty", "retrievability"].includes(input.metric) &&
        Number.isSafeInteger(input.lower) &&
        input.lower >= 0 &&
        (input.upper === undefined ||
          (Number.isSafeInteger(input.upper) && input.upper > input.lower))
      )
        result = await call(command, {
          search: input.search,
          metric: input.metric,
          lower: input.lower,
          upper: input.upper,
        });
      else if (
        (command === "cardDistributions" || command === "dueForecast") &&
        typeof input?.search === "string"
      )
        result = await call(command, { search: input.search });
      else if (command === "previewPreferences") result = await call(command, {});
      else if (command === "setPreviewBackOnly" && typeof input?.enabled === "boolean")
        result = await call(command, { enabled: input.enabled });
      else if (command === "setForecastBacklog" && typeof input?.show === "boolean")
        result = await call(command, { show: input.show });
      else if (
        command === "forecastCardSearch" &&
        typeof input?.search === "string" &&
        Number.isSafeInteger(input.lower) &&
        Number.isSafeInteger(input.upper) &&
        input.upper >= input.lower
      )
        result = await call(command, {
          search: input.search,
          lower: input.lower,
          upper: input.upper,
        });
      else if (command === "setGraphInactivePreference" && typeof input?.separate === "boolean")
        result = await call(command, { separate: input.separate });
      else if (
        command === "statistics" &&
        [7, 30, 365].includes(input?.days) &&
        (input.includeForecast === undefined || typeof input.includeForecast === "boolean") &&
        (input.deckId === undefined || (Number.isSafeInteger(input.deckId) && input.deckId > 0))
      )
        result = await reads.current(
          (path, { studyTiming }) => {
            if (!studyTiming) throw Error("The scheduler clock is unavailable.");
            return batch.statistics(
              path,
              {
                days: input.days,
                deckId: input.deckId,
                includeForecast: input.includeForecast,
              },
              studyTiming,
            );
          },
          { includeStudyTiming: true },
        );
      else if (
        command === "statisticsCards" &&
        Number.isSafeInteger(input?.startMs) &&
        input.startMs >= 0 &&
        Number.isSafeInteger(input.endMs) &&
        input.endMs > input.startMs &&
        input.endMs - input.startMs <= 365 * 86400000 &&
        (input.rating === undefined || [1, 2, 3, 4].includes(input.rating)) &&
        (input.deckId === undefined || (Number.isSafeInteger(input.deckId) && input.deckId > 0))
      )
        result = await reads.current(
          async (path, { studyTiming }) => {
            if (!studyTiming) throw Error("The scheduler clock is unavailable.");
            const { ids, query } = await batch.statisticsCards(
              path,
              {
                startMs: input.startMs,
                endMs: input.endMs,
                deckId: input.deckId,
                rating: input.rating,
              },
              studyTiming.cutoff,
            );
            if (query) {
              const matches = new Set(
                await call("browserMatchIds", { mode: "cards", scope: "all", query }),
              );
              if (matches.size === ids.length && ids.every((id) => matches.has(id))) return query;
            }
            return "cid:" + (ids.join(",") || "0");
          },
          { includeStudyTiming: true, includeRevision: true },
        );
      else if (
        command === "changeSavedSearch" &&
        input?.action === "save" &&
        typeof input.name === "string" &&
        typeof input.query === "string" &&
        cardScopes.includes(input.scope) &&
        (input.original === undefined || validSavedSearch(input.original))
      )
        result = await call(command, {
          action: "save",
          name: input.name,
          query: input.query,
          scope: input.scope,
          original: input.original,
        });
      else if (
        command === "changeSavedSearch" &&
        input?.action === "delete" &&
        validSavedSearch(input.original)
      )
        result = await call(command, { action: "delete", original: input.original });
      else if (
        command === "editorDuplicates" &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0 &&
        (input.noteId === undefined || (Number.isSafeInteger(input.noteId) && input.noteId > 0)) &&
        typeof input.firstField === "string" &&
        Number.isSafeInteger(input.index) &&
        input.index >= 0
      )
        result = await reads.current(
          (path, context) =>
            batch.editorDuplicates(
              path,
              {
                modelId: input.modelId,
                noteId: input.noteId,
                firstField: input.firstField,
                index: input.index,
              },
              context.missingDeck,
            ),
          { includeDeckLabel: true },
        );
      else if (
        command === "copyNoteDraft" &&
        ((Number.isSafeInteger(input?.cardId) && input.cardId > 0 && input.noteId === undefined) ||
          (Number.isSafeInteger(input?.noteId) && input.noteId > 0 && input.cardId === undefined))
      )
        result = await creationOptions(
          input.cardId ? { cardId: input.cardId } : { noteId: input.noteId },
        );
      else if (command === "creationOptions") result = await creationOptions();
      else if (
        command === "noteImage" &&
        typeof input?.name === "string" &&
        (input.data === undefined || typeof input.data === "string")
      )
        result = await noteImage(call, { name: input.name, data: input.data });
      else if (
        command === "setFieldPin" &&
        Number.isSafeInteger(input?.modelId) &&
        input.modelId > 0 &&
        typeof input.name === "string" &&
        input.name.length > 0 &&
        typeof input.pinned === "boolean"
      )
        result = await call(command, {
          modelId: input.modelId,
          name: input.name,
          pinned: input.pinned,
        });
      else if (
        (command === "createNote" || command === "createNextNote") &&
        (input?.source === undefined ||
          (Number.isSafeInteger(input.source?.noteId) &&
            input.source.noteId > 0 &&
            typeof input.source.revision === "string")) &&
        Number.isSafeInteger(input?.deckId) &&
        Number.isSafeInteger(input.modelId) &&
        typeof input.guid === "string" &&
        input.guid.length > 0 &&
        input.guid.length <= 16 &&
        [input.names, input.fields].every(
          (values) => Array.isArray(values) && values.every((v) => typeof v === "string"),
        ) &&
        typeof input.tags === "string"
      )
        result = await call(command, input);
      else if (
        command === "replaceScope" &&
        ((input?.mode === "collection" && Array.isArray(input.ids) && input.ids.length === 0) ||
          (["cards", "notes"].includes(input?.mode) && validCardIds(input.ids)))
      )
        result = await call(command, { mode: input.mode, ids: input.ids });
      else if (
        command === "replaceNotes" &&
        validOperationTicket(input?.ticket) &&
        ["allFields", "field", "tags"].includes(input.target) &&
        typeof input.field === "string" &&
        typeof input.search === "string" &&
        input.search.length > 0 &&
        typeof input.replacement === "string" &&
        typeof input.regex === "boolean" &&
        typeof input.matchCase === "boolean"
      )
        result = await call(command, {
          ticket: input.ticket,
          target: input.target,
          field: input.field,
          search: input.search,
          replacement: input.replacement,
          regex: input.regex,
          matchCase: input.matchCase,
        });
      else if (command === "undoReplaceNotes" && validOperationTicket(input?.ticket))
        result = await call(command, { ticket: input.ticket });
      else if (
        (command === "previewDeleteNotes" || command === "noteTypeChangeScope") &&
        ["notes", "cards"].includes(input?.mode) &&
        validCardIds(input.ids)
      )
        result = await call(command, { mode: input.mode, ids: input.ids });
      else if (
        command === "noteTypeMapping" &&
        validOperationTicket(input?.ticket) &&
        Number.isSafeInteger(input.targetId) &&
        input.targetId > 0
      )
        result = await call(command, { ticket: input.ticket, targetId: input.targetId });
      else if (
        command === "convertNoteType" &&
        validOperationTicket(input?.ticket) &&
        [input.fields, input.cards].every(
          (values) =>
            Array.isArray(values) && values.every((v) => Number.isSafeInteger(v) && v >= -1),
        )
      )
        result = await call(command, {
          ticket: input.ticket,
          fields: input.fields,
          cards: input.cards,
        });
      else if (
        command === "restoreType" &&
        validOperationTicket(input?.ticket) &&
        isStockNoteType(input.kind)
      )
        result = await call(command, { ticket: input.ticket, kind: input.kind });
      else if (
        (command === "undoTypeConversion" ||
          command === "deleteType" ||
          command === "undoDeleteType" ||
          command === "undoRestoreType" ||
          command === "deleteNotes" ||
          command === "undoDeleteNotes") &&
        validOperationTicket(input?.ticket)
      )
        result = await call(command, { ticket: input.ticket });
      else if (command === "scheduleScope" && validCardIds(input?.cardIds))
        result = await call(command, { cardIds: input.cardIds });
      else if (
        command === "scheduleCards" &&
        validOperationTicket(input?.ticket) &&
        validSchedule(input.change)
      )
        result = await call(command, { ticket: input.ticket, change: input.change });
      else if (command === "undoSchedule" && validOperationTicket(input?.ticket))
        result = await call(command, { ticket: input.ticket });
      else if (command === "browserSidebarSearch" && validSidebarSearch(input))
        result = await call(command, input);
      else if (command === "browserSidebarCatalog" || command === "tagCatalog")
        result = await call(command, {});
      else if (
        command === "changeTagCatalog" &&
        validOperationTicket(input?.ticket) &&
        validTagCatalogAction(input?.action)
      )
        result = await call(command, { ticket: input.ticket, action: input.action });
      else if (
        (command === "undoTags" || command === "undoMoveCards") &&
        validOperationTicket(input?.ticket)
      )
        result = await call(command, { ticket: input.ticket });
      else if (
        command === "changeTags" ||
        command === "batchTagSummary" ||
        command === "setNotesMarked"
      ) {
        const selection = tagSelection(input);
        if (!selection) throw Error("Select notes or cards to edit tags.");
        if (command === "batchTagSummary")
          result = await reads.current((path) => batch.tags(path, selection));
        else if (command === "setNotesMarked") {
          if (typeof input.marked !== "boolean")
            throw Error("Choose whether to mark the selected notes.");
          result = await call(command, { ...selection, marked: input.marked });
        } else {
          if (
            !["add", "remove"].includes(input.mode) ||
            typeof input.tags !== "string" ||
            !input.tags.trim()
          )
            throw Error("Choose a tag operation and enter at least one tag.");
          result = await call(command, { ...selection, mode: input.mode, tags: input.tags });
        }
      } else if (command === "toggleBrowserCards") {
        if (!validBrowserToggle(input)) throw Error("Choose a current row from the selection.");
        result = await call(command, input);
      } else if (
        command === "changeCards" &&
        validCardIds(input?.cardIds) &&
        schedulingActions.includes(input.action)
      )
        result = await call("changeCards", { cardIds: input.cardIds, action: input.action });
      else if (
        command === "changeCards" &&
        validCardIds(input?.cardIds) &&
        input.action === "flag" &&
        Number.isInteger(input.flag) &&
        input.flag >= 0 &&
        input.flag <= 7
      )
        result = await call("changeCards", {
          cardIds: input.cardIds,
          action: "flag",
          flag: input.flag,
        });
      else if (
        command === "browserFilterValues" &&
        ["deck", "tag", "note", "card"].includes(input?.field)
      )
        result = await reads.current((path) => readBrowserFilterValues(path, input.field));
      else if (
        command === "browserRowRange" &&
        typeof input?.query === "string" &&
        cardScopes.includes(input.scope) &&
        ["cards", "notes"].includes(input.mode) &&
        validBrowserSort(input.sort, input.mode === "notes") &&
        validCardIds([input.anchorId, input.targetId])
      )
        result = await reads.current(() => browserRowRange(call, input));
      else if (
        command === "browserMatchIds" &&
        typeof input?.query === "string" &&
        cardScopes.includes(input.scope) &&
        ["cards", "notes"].includes(input.mode) &&
        (input.order === undefined ||
          (input.order &&
            typeof input.order === "object" &&
            !Array.isArray(input.order) &&
            validBrowserSort(input.order.sort, input.mode === "notes")))
      )
        result = await call(command, {
          mode: input.mode,
          query: input.query,
          scope: input.scope,
          ...(input.order ? { order: { sort: input.order.sort } } : {}),
        });
      else if (command === "moveDestinations") result = await reads.current(batch.destinations);
      else if (
        command === "moveCards" &&
        Number.isSafeInteger(input?.deckId) &&
        input.deckId > 0 &&
        validCardIds(input.cardIds)
      )
        result = await call("moveCards", { deckId: input.deckId, cardIds: input.cardIds });
      else if (
        (command === "browseCards" ||
          command === "browseCardGrid" ||
          command === "browseNotes" ||
          command === "browseNoteGrid") &&
        (input?.pageSize === undefined ||
          (command === "browseCards" &&
            Number.isSafeInteger(input.pageSize) &&
            input.pageSize >= 1 &&
            input.pageSize <= 50)) &&
        (input?.includeFaces === undefined ||
          (command === "browseNoteGrid" && typeof input.includeFaces === "boolean")) &&
        (input?.includeRetrievability === undefined ||
          (command !== "browseNotes" && typeof input.includeRetrievability === "boolean")) &&
        (input?.includeAnswer === undefined ||
          ((command === "browseCards" || command === "browseCardGrid") &&
            typeof input.includeAnswer === "boolean")) &&
        typeof input?.query === "string" &&
        cardScopes.includes(input.scope) &&
        validBrowserSort(input.sort, command === "browseNotes" || command === "browseNoteGrid") &&
        (input.dueOrder === undefined ||
          ((command === "browseCards" || command === "browseCardGrid") &&
            ["asc", "desc"].includes(input.dueOrder))) &&
        Number.isSafeInteger(input.page) &&
        input.page >= 0
      ) {
        const search = {
          query: input.query,
          scope: input.scope,
          page: input.page,
          ...(input.pageSize === undefined ? {} : { pageSize: input.pageSize }),
          ...(input.sort ? { sort: input.sort } : {}),
          ...(input.dueOrder ? { dueOrder: input.dueOrder } : {}),
          ...(command === "browseCards" || command === "browseCardGrid"
            ? { includeAnswer: input.includeAnswer ?? command === "browseCardGrid" }
            : {}),
        };
        if (command === "browseCards" || command === "browseCardGrid") {
          const readPage = command === "browseCards" ? readBrowserCards : readCardGridPage;
          result = await reads.current((path) =>
            readPage(path, () =>
              call("cardGridSource", {
                ...search,
                includeRetrievability: input.includeRetrievability ?? true,
              }),
            ),
          );
        } else if (command === "browseNoteGrid") {
          result = await reads.current((path) =>
            readNoteGridPage(path, () =>
              call("noteGridSource", {
                ...search,
                includeFaces: input.includeFaces ?? true,
                includeRetrievability: input.includeRetrievability ?? true,
              }),
            ),
          );
        } else result = await call("browseNotes", search);
      } else if (
        command === "editableNote" &&
        (Number.isSafeInteger(input?.cardId) || Number.isSafeInteger(input?.noteId))
      ) {
        const target = Number.isSafeInteger(input.cardId)
          ? { cardId: input.cardId }
          : { noteId: input.noteId };
        result = await reads.current(
          (path, context) => batch.editableNote(path, target, context.missingDeck),
          { includeDeckLabel: true },
        );
      } else if (command === "cardFields" && Number.isSafeInteger(input?.cardId))
        result = await cardFields(input.cardId);
      else if (command === "cardInfo" && Number.isSafeInteger(input?.cardId))
        result = await call(command, { cardId: input.cardId });
      else if (command === "noteDetails" && Number.isSafeInteger(input?.noteId))
        result = await reads.current(
          (path, context) => batch.noteDetails(path, input.noteId, context.missingDeck),
          { includeDeckLabel: true },
        );
      else if (
        (command === "saveNote" || command === "saveNoteResult") &&
        ((command === "saveNote" && input?.commandId === undefined) ||
          validOperationTicket(input?.commandId)) &&
        Number.isSafeInteger(input?.noteId) &&
        typeof input.revision === "string" &&
        /^[a-f0-9]{64}$/.test(input.revision) &&
        Array.isArray(input.fields) &&
        input.fields.every((field: unknown) => typeof field === "string") &&
        typeof input.tags === "string"
      )
        result = await call(command, {
          commandId: input.commandId,
          noteId: input.noteId,
          revision: input.revision,
          fields: input.fields,
          tags: input.tags,
        });
      else if (
        (command === "editCard" || command === "previewCard") &&
        desktop &&
        Number.isSafeInteger(input?.cardId)
      ) {
        if (command === "previewCard" && openPreview) {
          if (input.search !== undefined && !validPreviewSearch(input.search))
            return fail(400, "Invalid preview search.");
          if (input.follow !== undefined && typeof input.follow !== "boolean")
            return fail(400, "Invalid preview follow option.");
          await previews.show(input.cardId, input.search, input.follow);
          result = null;
        } else result = await call(command, { cardId: input.cardId });
      } else if (
        command === "previewAt" &&
        desktop &&
        openPreview &&
        typeof input?.token === "string"
      )
        result = previews.at(input.token, input.index);
      else if (
        command === "pinDeck" &&
        Number.isSafeInteger(input?.deckId) &&
        typeof input.pinned === "boolean"
      )
        result = await call("pinDeck", { deckId: input.deckId, pinned: input.pinned });
      else if (command === "deckCovers") result = await call("deckCovers", {});
      else if (
        command === "setDeckCover" &&
        Number.isSafeInteger(input?.deckId) &&
        input.deckId > 0 &&
        (input.art === null || validDeckArt(input.art))
      )
        result = await call("setDeckCover", { deckId: input.deckId, art: input.art });
      else if (command === "setSidebar" && typeof input?.collapsed === "boolean")
        result = await call("setSidebar", { collapsed: input.collapsed });
      else if (
        (command === "organizeDeckOptions" ||
          command === "previewDeleteDeck" ||
          command === "customStudyOptions" ||
          command === "deckPresets" ||
          command === "deckLimits") &&
        Number.isSafeInteger(input?.deckId) &&
        input.deckId > 0
      )
        result = await call(command, { deckId: input.deckId });
      else if (
        (command === "simulateDeckPreset" || command === "estimatePresetRetention") &&
        validPresetSimulation(input)
      )
        result = await call(command, input);
      else if (command === "evaluateDeckPreset" && validPresetEvaluation(input))
        result = await call(command, input);
      else if (command === "presetRetentionWorkload" && validPresetWorkload(input))
        result = await call(command, input);
      else if (command === "optimizeAllPresets" && validBatchOptimization(input))
        result = await call(command, input);
      else if (command === "applyPresetBatch" && validOperationTicket(input?.ticket))
        result = await call(command, { ticket: input.ticket });
      else if (command === "optimizeDeckPreset" && validPresetOptimization(input))
        result = await call(command, input);
      else if (command === "cancelPresetOptimization" && validOperationTicket(input?.job))
        result = await call(command, { job: input.job });
      else if (command === "saveDeckPreset" && validPresetChange(input))
        result = await call(command, input);
      else if (
        command === "saveDeckLimits" &&
        validOperationTicket(input?.ticket) &&
        validDeckLimits(input)
      )
        result = await call(command, {
          ticket: input.ticket,
          overrides: input.overrides,
          ...(input.preset ? { preset: input.preset } : {}),
          ...(input.policy ? { policy: input.policy } : {}),
        });
      else if (
        command === "previewMoveDeckBranches" &&
        Array.isArray(input?.deckIds) &&
        input.deckIds.length > 0 &&
        input.deckIds.every((id: unknown) => Number.isSafeInteger(id) && Number(id) > 0) &&
        (input.parentId === null || (Number.isSafeInteger(input.parentId) && input.parentId > 0))
      )
        result = await call(command, { deckIds: input.deckIds, parentId: input.parentId });
      else if (
        (command === "organizeDeck" || command === "organizeDeckResult") &&
        validOperationTicket(input?.ticket) &&
        typeof input.name === "string" &&
        typeof input.parentPath === "string" &&
        (input.parentId === null || (Number.isSafeInteger(input.parentId) && input.parentId > 0))
      )
        result = await call(command, {
          ticket: input.ticket,
          name: input.name,
          parentId: input.parentId,
          parentPath: input.parentPath,
        });
      else if (
        command === "applyCustomStudy" &&
        validOperationTicket(input?.ticket) &&
        validStudyChoice(input)
      )
        result = await call(command, input);
      else if (
        (command === "undoOrganizeDeck" ||
          command === "moveDeckBranches" ||
          command === "undoMoveDeckBranches" ||
          command === "undoCustomStudy" ||
          command === "deleteDeck" ||
          command === "undoDeleteDeck") &&
        validOperationTicket(input?.ticket)
      )
        result = await call(command, { ticket: input.ticket });
      else if (command === "regularDeckNames") result = await call(command, {});
      else if (
        command === "createDeck" &&
        typeof input?.name === "string" &&
        (input.art === undefined || validDeckArt(input.art))
      )
        result = await call("createDeck", { name: input.name, art: input.art });
      else if (
        command === "native" &&
        desktop &&
        nativeActions.includes(input?.action as NativeAction) &&
        (input.deckId === undefined || Number.isSafeInteger(input.deckId)) &&
        (input.modelId === undefined || Number.isSafeInteger(input.modelId))
      )
        result = await call("native", input);
      else return fail(400, "Unsupported action.");
      if (
        web &&
        (command === "orbitSyncStep" || command === "orbitResolveConflict") &&
        result?.changed &&
        result.reviewChanged !== false
      )
        web.changed();
      // A review Action prepares its own next turn. Another tab's edit
      // can invalidate that preparation before the relay is reachable.
      if (!review && reviewChanged(res)) web?.changed();
      // The web reviewer already commits through the shared mutation hook.
      if (!review && activity !== undefined && activity !== call.syncActivity?.())
        res.setHeader("Orbit-Sync-Activity", "1");
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      fail(400, error instanceof Error ? error.message : "Request failed.");
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not start the local server.");
  origin = "http://127.0.0.1:" + address.port;
  return {
    url: origin + "/#" + token,
    openStudyFrame: () => frames.open(origin),
    whileCollectionReadsSuspended: reads.whileSuspended,
    clearPreview: previews.clear,
    clearImports: imports.invalidate,
    close: () => {
      void frames.close();
      server.close();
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
