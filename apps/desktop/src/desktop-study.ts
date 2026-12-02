import type { BrowserWindow } from "electron";
import { performance } from "node:perf_hooks";
import type { Call, Commands, ReviewCardPosition } from "@orbit/contracts";
import type { reviewSummaryWindow } from "./review-summary-window.ts";
import { studyReviewWindow } from "./study-review-window.ts";
import { StudySession } from "./study-session.ts";

interface Options {
  workspace: BrowserWindow;
  workspaceUrl: string;
  scheduler: Call;
  summary: ReturnType<typeof reviewSummaryWindow>;
  showInfo: (position: ReviewCardPosition) => void;
  refreshInfo: () => void;
  setMenu: (id: string | null) => void;
}

export function desktopStudy({
  workspace,
  workspaceUrl,
  scheduler,
  summary,
  showInfo,
  refreshInfo,
  setMenu,
}: Options) {
  let session: StudySession | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  const viewer = studyReviewWindow(workspaceUrl, (id) => {
    if (session?.id === id) reset();
  });

  function reset() {
    session = undefined;
    viewer.close();
    summary.close();
    refreshInfo();
    setMenu(null);
  }
  function current(id?: string) {
    if (!session || (id !== undefined && id !== session.id))
      throw Error("This study session has changed.");
    return session;
  }
  function workspaceEvent(name: string, value: unknown) {
    workspace.webContents.send("orbit:event", name, value);
    workspace.show();
    workspace.focus();
  }
  async function show(s: StudySession) {
    await viewer.open(s.id, s.deck.name);
    if (session === s && !s.finished) setMenu(s.id);
  }
  async function finish(s: StudySession, early: boolean) {
    const bounds = viewer.bounds() ?? workspace.getBounds();
    s.finish(early);
    viewer.close();
    setMenu(null);
    refreshInfo();
    await summary.open({
      id: s.id,
      bounds,
      title: s.deck.name + (early ? " — Session ended" : " — Session complete"),
    });
  }
  async function queue(id: string) {
    const s = current(id);
    if (s.finished) return null;
    const card = await scheduler("schedulerQueue", { deckId: s.deck.id, runtime: "browser" });
    current(id);
    if (!card) {
      await finish(s, false);
      return null;
    }
    const last = s.card?.cardId;
    const result = s.present(card);
    if (last !== card.cardId) refreshInfo();
    return result;
  }
  async function start(deckId?: number) {
    if (session && session.deck.id === deckId && !session.finished) {
      viewer.focus();
      return null;
    }
    const deck = await scheduler("schedulerDeck", { deckId });
    if (session?.deck.id === deck.id && session.finished && session.endedEarly) {
      summary.close();
      session.resume();
    } else {
      reset();
      session = new StudySession(deck);
    }
    await show(session);
    return null;
  }
  async function grade(input: Commands["gradeStudyCard"]["input"]) {
    const s = current(input.id);
    const card = s.card;
    if (s.finished || !card || input.turn !== s.turn) throw Error("This card has already changed.");
    try {
      const receipt = await scheduler("schedulerGrade", {
        cardId: card.cardId,
        deckId: s.deck.id,
        turn: card.turn,
        rating: input.rating,
        elapsedMs: Math.floor(performance.now() - s.cardStarted),
      });
      current(input.id);
      if (receipt) s.entries.push(receipt);
      s.previous = card.cardId;
      s.card = undefined;
    } finally {
      viewer.refresh();
      refreshInfo();
    }
    return null;
  }
  async function bury(input: Commands["buryStudyCard"]["input"]) {
    const s = current(input.id);
    const card = s.card;
    if (s.finished || !card || input.turn !== s.turn) throw Error("This card has already changed.");
    try {
      await scheduler("schedulerBury", { cardId: card.cardId, deckId: s.deck.id, turn: card.turn });
      current(input.id);
      s.previous = card.cardId;
      s.card = undefined;
    } finally {
      viewer.refresh();
      refreshInfo();
    }
    return null;
  }
  async function summaryAction(input: Commands["reviewSummaryAction"]["input"]) {
    const s = current(input.id);
    if (!s.finished) throw Error("This session is still in progress.");
    if (input.action === "close") {
      reset();
      workspace.focus();
      return null;
    }
    if (input.action === "browse" || input.action === "undo") {
      const log = await scheduler("schedulerLog", { entries: s.entries });
      current(input.id);
      if (input.action === "browse") {
        const ids = new Set(
          log.entries
            .filter((e) => !input.rating || e.rating === input.rating)
            .map((e) => e.cardId),
        );
        if (!ids.size) throw Error("These ratings no longer have cards to browse.");
        workspaceEvent("browse", "cid:" + [...ids].join(","));
        return null;
      }
      const entry = log.entries.at(-1);
      if (!entry || !log.canUndo)
        throw Error("Another collection change now comes after this rating.");
      await scheduler("schedulerUndo", { entry });
      current(input.id);
      s.entries = log.entries.filter((e) => e.id !== entry.id);
      s.previous = s.entries.at(-1)?.cardId;
    } else if (!s.endedEarly) throw Error("This review queue is complete.");
    summary.close();
    s.resume();
    await show(s);
    return null;
  }
  type StudyInputs = {
    [K in keyof Commands]: { command: K; input: Commands[K]["input"] };
  }[keyof Commands];
  async function route(request: StudyInputs) {
    const { command, input } = request;
    switch (command) {
      case "native":
        return start(input.deckId);
      case "studyQueue":
        return queue(input.id);
      case "applyStudyScheduling": {
        const s = current(input.id);
        const card = s.card;
        if (s.finished || !card || input.turn !== s.turn)
          throw Error("This card has already changed.");
        const ready = await scheduler("schedulerApplyTransform", {
          deckId: s.deck.id,
          cardId: card.cardId,
          turn: card.turn,
          states: input.states,
        });
        current(input.id);
        s.card = ready;
        return { ...ready, turn: s.turn };
      }
      case "buryStudyCard":
        return bury(input);
      case "gradeStudyCard":
        return grade(input);
      case "endStudySession": {
        const s = current(input.id);
        if (!s.finished) await finish(s, true);
        return null;
      }
      case "showStudyInfo":
        current(input.id);
        showInfo(input.position);
        return null;
      case "editReviewNote": {
        const s = current(input.id);
        if (!s.card) throw Error("Wait for the current card to load.");
        workspaceEvent("editReviewNote", { sessionId: s.id, cardId: s.card.cardId });
        return null;
      }
      case "returnToReview":
        if (session?.id === input.sessionId && session.card?.cardId === input.cardId) {
          viewer.focus();
          viewer.refresh();
        }
        return null;
      case "reviewCardInfo": {
        const id = input.position === "current" ? session?.card?.cardId : session?.previous;
        return id ? scheduler("cardInfo", { cardId: id }) : null;
      }
      case "reviewSummary": {
        const s = current();
        const log = await scheduler("schedulerLog", { entries: s.entries });
        return s.summary(log.entries, log.canUndo);
      }
      case "reviewSummaryAction":
        return summaryAction(input);
      default:
        throw Error("Unknown study action.");
    }
  }
  const actions = new Set<keyof Commands>([
    "studyQueue",
    "applyStudyScheduling",
    "gradeStudyCard",
    "buryStudyCard",
    "endStudySession",
    "editReviewNote",
    "returnToReview",
    "reviewCardInfo",
    "reviewSummary",
    "reviewSummaryAction",
    "showStudyInfo",
  ]);
  const call: Call = (command, input) => {
    if (
      !(command === "native" && "action" in input && input.action === "study") &&
      !actions.has(command)
    )
      return scheduler(command, input);
    const next = pending.then(() => route({ command, input } as StudyInputs));
    pending = next.catch(() => {});
    return next as Promise<Commands[typeof command]["output"]>;
  };
  return { call, reset, refresh: viewer.refresh };
}
