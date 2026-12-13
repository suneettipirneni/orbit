import { readStudyStatistics } from "@orbit/collection/study-report";
import { readStudyCardSearch } from "@orbit/collection/study-card-search";
import { duplicateGroups, duplicateFields } from "@orbit/collection/duplicate-groups";
import { readCardFields } from "@orbit/collection/card-fields";
import { readNoteDetails } from "@orbit/collection/note-details";
import { readEditorDuplicates } from "@orbit/collection/editor-duplicates";
import { readCreationOptions } from "@orbit/collection/creation-options";
import { readEditableNote } from "@orbit/collection/editable-note";
import { readFieldDefinition, readTemplateLayout } from "@orbit/collection/note-type-editors";
import { readTypeCatalog } from "@orbit/collection/type-catalog";
import { readBrowserSelection } from "@orbit/collection/browser-selection";
import { parentPort } from "node:worker_threads";
import { readBatchTagSummary } from "@orbit/collection/batch-tag-summary";
import { readMoveDestinations } from "@orbit/collection/move-destinations";
import { previewFilter } from "@orbit/collection/filtered-sample";
import type { BatchRead } from "./batch-reader.ts";

function run(request: BatchRead) {
  switch (request.command) {
    case "previewFilter":
      return previewFilter(request.path, request.input);
    case "statistics":
      return readStudyStatistics(
        request.path,
        request.input.days,
        request.timing,
        request.input.deckId,
        request.input.includeForecast,
      );
    case "statisticsCards":
      return readStudyCardSearch(request.path, request.input, request.cutoff);
    case "findDuplicates":
      return duplicateGroups(request.path, request.field, request.noteIds);
    case "checkFields":
      return duplicateFields(request.path);
    case "creationOptions":
      return readCreationOptions(request.path, request.previous, request.target);
    case "cardFields":
      return readCardFields(request.path, request.cardId, request.clock);
    case "noteDetails":
      return readNoteDetails(request.path, request.noteId, request.missingDeck);
    case "editorDuplicates":
      return readEditorDuplicates(request.path, request.input, request.missingDeck);
    case "editableNote":
      return readEditableNote(request.path, request.target, request.missingDeck);
    case "browserSelection":
      return readBrowserSelection(request.path, request.selection);
    case "batchTagSummary":
      return readBatchTagSummary(request.path, request.selection);
    case "fieldDefinition":
      return readFieldDefinition(request.path, request.modelId);
    case "templateLayout":
      return readTemplateLayout(request.path, request.modelId);
    case "typeCatalog":
      return readTypeCatalog(request.path);
    case "moveDestinations":
      return readMoveDestinations(request.path);
  }
}

parentPort!.on("message", async ({ id, request }: { id: number; request: BatchRead }) => {
  try {
    const result = await run(request);
    parentPort!.postMessage({ id, result });
  } catch (error) {
    parentPort!.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
