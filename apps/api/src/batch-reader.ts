import type { StudyTiming } from "@orbit/collection/study-report";
import type { readStudyCardSearch } from "@orbit/collection/study-card-search";
import type { CatalogSource } from "@orbit/collection/type-catalog";
import { Worker } from "node:worker_threads";
import type {
  Commands,
  StudyClock,
  CardFields,
  CreationOptions,
  EditableNote,
  EditTarget,
  BatchTagSummary,
  BrowserSelection,
  FieldDefinition,
  TemplateLayout,
  MoveDestination,
  TagSelection,
} from "@orbit/contracts";

export type BatchRead =
  | { command: "previewFilter"; path: string; input: Commands["previewFilter"]["input"] }
  | {
      path: string;
      command: "statistics";
      input: Commands["statistics"]["input"];
      timing: StudyTiming;
    }
  | {
      path: string;
      command: "statisticsCards";
      input: Commands["statisticsCards"]["input"];
      cutoff: number;
    }
  | {
      path: string;
      command: "creationOptions";
      previous?: Record<string, string>;
      target?: EditTarget;
    }
  | { path: string; command: "cardFields"; cardId: number; clock: StudyClock }
  | { path: string; command: "noteDetails"; noteId: number; missingDeck?: string }
  | {
      path: string;
      command: "editorDuplicates";
      input: Commands["editorDuplicates"]["input"];
      missingDeck?: string;
    }
  | { path: string; command: "editableNote"; target: EditTarget; missingDeck?: string }
  | { path: string; command: "fieldDefinition" | "templateLayout"; modelId: number }
  | { path: string; command: "findDuplicates"; field: string; noteIds?: number[] }
  | { path: string; command: "checkFields" }
  | { path: string; command: "typeCatalog" | "moveDestinations" }
  | { path: string; command: "batchTagSummary" | "browserSelection"; selection: TagSelection };
type Reply =
  | {
      id: number;
      result:
        | Commands["statistics"]["output"]
        | ReturnType<typeof readStudyCardSearch>
        | CreationOptions
        | Commands["noteDetails"]["output"]
        | Commands["editorDuplicates"]["output"]
        | CardFields
        | EditableNote
        | BrowserSelection
        | BatchTagSummary
        | MoveDestination[]
        | Commands["findDuplicates"]["output"]
        | string[]
        | CatalogSource
        | FieldDefinition
        | TemplateLayout;
    }
  | { id: number; error: string };

export function batchReader() {
  let thread: Worker | undefined;
  let closed = false;
  let nextId = 0;
  const pending = new Map<number, (reply: Reply) => void>();

  function start() {
    const worker = new Worker(new URL("./batch-worker.ts", import.meta.url), { execArgv: [] });
    thread = worker;
    worker.on("message", (reply: Reply) => {
      pending.get(reply.id)?.(reply);
      pending.delete(reply.id);
    });
    function stopped(error: Error) {
      if (thread !== worker) return;
      thread = undefined;
      for (const [id, complete] of pending) complete({ id, error: error.message });
      pending.clear();
    }
    worker.once("error", stopped);
    worker.once("exit", () => stopped(Error("The collection reader stopped.")));
    return worker;
  }

  function read<Result>(request: BatchRead): Promise<Result> {
    return new Promise((resolve, reject) => {
      if (closed) throw Error("The workspace closed.");
      const worker = thread ?? start();
      const id = ++nextId;
      worker.postMessage({ id, request });
      pending.set(id, (reply) => {
        if ("error" in reply) reject(Error(reply.error));
        else resolve(reply.result as Result);
      });
    });
  }
  return {
    previewFilter: (path: string, input: Commands["previewFilter"]["input"]) =>
      read<Commands["previewFilter"]["output"]>({ command: "previewFilter", path, input }),
    statistics: (path: string, input: Commands["statistics"]["input"], timing: StudyTiming) =>
      read<Commands["statistics"]["output"]>({ path, command: "statistics", input, timing }),
    statisticsCards: (path: string, input: Commands["statisticsCards"]["input"], cutoff: number) =>
      read<ReturnType<typeof readStudyCardSearch>>({
        path,
        command: "statisticsCards",
        input,
        cutoff,
      }),
    checkFields: (path: string) => read<string[]>({ path, command: "checkFields" }),
    findDuplicates: (path: string, field: string, noteIds?: number[]) =>
      read<Commands["findDuplicates"]["output"]>({
        path,
        command: "findDuplicates",
        field,
        noteIds,
      }),
    creationOptions: (path: string, previous?: Record<string, string>, target?: EditTarget) =>
      read<CreationOptions>({ command: "creationOptions", path, previous, target }),
    cardFields: (path: string, cardId: number, clock: StudyClock) =>
      read<CardFields>({ command: "cardFields", path, cardId, clock }),
    noteDetails: (path: string, noteId: number, missingDeck?: string) =>
      read<Commands["noteDetails"]["output"]>({
        command: "noteDetails",
        path,
        noteId,
        missingDeck,
      }),
    editorDuplicates: (
      path: string,
      input: Commands["editorDuplicates"]["input"],
      missingDeck?: string,
    ) =>
      read<Commands["editorDuplicates"]["output"]>({
        command: "editorDuplicates",
        path,
        input,
        missingDeck,
      }),
    editableNote: (path: string, target: EditTarget, missingDeck?: string) =>
      read<EditableNote>({ command: "editableNote", path, target, missingDeck }),
    fieldDefinition: (path: string, modelId: number) =>
      read<FieldDefinition>({ command: "fieldDefinition", path, modelId }),
    templateLayout: (path: string, modelId: number) =>
      read<TemplateLayout>({ command: "templateLayout", path, modelId }),
    catalog: (path: string) => read<CatalogSource>({ path, command: "typeCatalog" }),
    selection: (path: string, selection: TagSelection) =>
      read<BrowserSelection>({ path, command: "browserSelection", selection }),
    tags: (path: string, selection: TagSelection) =>
      read<BatchTagSummary>({ path, command: "batchTagSummary", selection }),
    destinations: (path: string) => read<MoveDestination[]>({ path, command: "moveDestinations" }),
    async close() {
      closed = true;
      await thread?.terminate();
    },
  };
}
