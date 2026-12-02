import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, CustomStudyResult } from "@orbit/contracts";
import { config } from "../config.ts";
import { studyTiming } from "../library.ts";
import { branch, deckNames } from "./branches.ts";
import { ticketBook, undo, undoStatus, canUndo, type Applied } from "./tickets.ts";

type Tags = { name: string; include: boolean; exclude: boolean }[];
const modes = {
  newLimit: "newLimitDelta",
  reviewLimit: "reviewLimitDelta",
  forgotten: "forgotDays",
  ahead: "reviewAheadDays",
  preview: "previewDays",
} as const;
function count(core: CoreCollection, id: number) {
  const homes = JSON.stringify([id, ...branch(core, id).children.map((d) => d.id)]);
  return Number(
    core.query(
      "SELECT count(*) FROM cards WHERE did IN(SELECT value FROM json_each(?)) OR odid IN(SELECT value FROM json_each(?))",
      [homes, homes],
    )[0][0],
  );
}
export function customStudyCommands(core: CoreCollection) {
  const sessionName = core.invoke<{ val: string }>("TranslateString", {
    moduleIndex: 9,
    messageIndex: 10,
  }).val;
  const previous = () => deckNames(core).find((d) => d.path === sessionName)?.id;
  const plans = ticketBook<
    {
      id: number;
      day: number;
      path: string;
      existing?: number;
      tags: Set<string>;
      choice?: string;
      result?: Omit<CustomStudyResult, "canUndo">;
    } & Applied
  >("Custom study");
  return {
    customStudyOptions({ deckId }: { deckId: number }) {
      const deck = branch(core, deckId);
      if (deck.filtered) throw Error("Choose a regular deck for custom study.");
      const defaults = core.invoke<{
        tags: Tags;
        extendNew: number;
        extendReview: number;
        availableNew: number;
        availableNewInChildren: number;
        availableReview: number;
        availableReviewInChildren: number;
      }>("CustomStudyDefaults", { deckId });
      const tags = new Map(defaults.tags.map((t) => [t.name, t]));
      const existing = previous();
      if (existing) {
        const homes = JSON.stringify([deckId, ...deck.children.map((d) => d.id)]);
        const rows = core.query(
          "SELECT DISTINCT n.tags FROM cards c JOIN notes n ON c.nid=n.id WHERE c.did=? AND c.odid IN(SELECT value FROM json_each(?))",
          [existing, homes],
        );
        const included = config<string[]>(core, "_deck_" + deckId + "_customStudyIncludeTags", []),
          excluded = config<string[]>(core, "_deck_" + deckId + "_customStudyExcludeTags", []);
        for (const [raw] of rows)
          for (const name of String(raw).trim().split(/\s+/))
            if (name && !tags.has(name))
              tags.set(name, {
                name,
                include: included.includes(name),
                exclude: excluded.includes(name),
              });
      }
      return {
        ticket: plans.issue({
          id: deckId,
          path: deck.path,
          day: studyTiming(core).today,
          existing,
          tags: new Set(tags.keys()),
        }),
        path: deck.path,
        total: count(core, deckId),
        sessionName,
        existingSession: !!existing && branch(core, existing).filtered,
        newLimit: defaults.extendNew,
        reviewLimit: defaults.extendReview,
        newCards: [defaults.availableNew, defaults.availableNewInChildren],
        reviewCards: [defaults.availableReview, defaults.availableReviewInChildren],
        tags: [...tags.values()].sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
    applyCustomStudy(input: Commands["applyCustomStudy"]["input"]) {
      const plan = plans.get(input.ticket);
      const req: Record<string, unknown> = { deckId: plan.id };
      if (input.mode === "cram") {
        const include = [...new Set(input.include)].sort(),
          exclude = [...new Set(input.exclude)].sort();
        if (
          include.some((name) => exclude.includes(name)) ||
          [...include, ...exclude].some((name) => !plan.tags.has(name))
        )
          throw Error("Choose an available tag once.");
        req.cram = {
          kind: "CRAM_KIND_" + input.kind.toUpperCase(),
          cardLimit: input.amount,
          tagsToInclude: include,
          tagsToExclude: exclude,
        };
      } else req[modes[input.mode]] = input.amount;
      const choice = JSON.stringify(req);
      if (plan.choice) {
        if (plan.undone || choice !== plan.choice)
          throw Error("Reopen Custom study to make another change.");
      } else {
        const deck = branch(core, plan.id);
        if (deck.filtered || deck.path !== plan.path || studyTiming(core).today !== plan.day)
          throw Error("The source deck or study day changed. Reopen Custom study.");
        const limit = input.mode === "newLimit" || input.mode === "reviewLimit";
        if (!limit && previous() !== plan.existing)
          throw Error("The custom study session changed. Reopen Custom study.");
        const before = undoStatus(core).lastStep;
        core.invoke("CustomStudy", req);
        const deckId = limit ? plan.id : Number(core.invoke<{ id: string }>("GetCurrentDeck").id);
        plan.choice = choice;
        plan.result = { deckId, path: branch(core, deckId).path, cards: count(core, deckId) };
        const after = undoStatus(core).lastStep;
        if (after !== before) plan.step = after;
      }
      return { ...plan.result!, canUndo: canUndo(core, plan) };
    },
    undoCustomStudy: ({ ticket }: { ticket: string }) => undo(core, plans.get(ticket)),
  };
}
