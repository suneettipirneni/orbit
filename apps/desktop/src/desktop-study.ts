import type { BrowserWindow } from "electron";
import { setTimeout as delay } from "node:timers/promises";
import { ratingFeedbackMs } from "@orbit/contracts/study-review";
import { performance } from "node:perf_hooks";
import type { Call, Commands, PreparedStudyTurn, ReviewCardPosition } from "@orbit/contracts";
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
  refreshWorkspace: () => void;
  openFrame: () => Promise<string>;
  setMenu: (id: string | null) => void;
}

export function desktopStudy({
  workspace,
  workspaceUrl,
  scheduler,
  summary,
  showInfo,
  refreshInfo,
  refreshWorkspace,
  openFrame,
  setMenu,
}: Options) {
  let session: StudySession | undefined;
  let advancing = false;
  let revision = 0;
  let opening: { id: string; read: Promise<Commands["schedulerQueue"]["output"]> } | undefined;
  let pending: Promise<unknown> = Promise.resolve();
  const viewer = studyReviewWindow(workspaceUrl, (id) => {
    if (session?.id === id) reset();
  });

  workspace.webContents.ipc.on("orbit:prepare-review", (event) => {
    if (event.senderFrame === workspace.webContents.mainFrame && !session) viewer.prepare();
  });
  workspace.webContents.ipc.on("orbit:discard-review", (event) => {
    if (event.senderFrame === workspace.webContents.mainFrame) viewer.discard();
  });
  workspace.once("closed", viewer.discard);

  function reset() {
    opening = undefined;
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
    // Overlap the scheduler with launching Chromium. Do not start the card
    // timer or issue a presentation until the renderer asks for this turn.
    const read = scheduler("schedulerQueue", { deckId: s.deck.id, runtime: "browser" });
    opening = { id: s.id, read };
    void read.catch(() => {}); // queue() handles failures unless the window was closed.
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
  async function queue({ id, resume }: Commands["studyQueue"]["input"]) {
    const s = current(id);
    if (s.finished) return null;
    const first = opening;
    opening = undefined;
    const card = await (first?.id === id
      ? first.read
      : scheduler("schedulerQueue", { deckId: s.deck.id, runtime: "browser" }));
    current(id);
    const last = s.card?.cardId;
    const result = s.read(card, resume);
    if (!result) await finish(s, false);
    else if (last !== result.cardId) refreshInfo();
    return result;
  }
  async function start(deckId?: number) {
    if (session && session.deck.id === deckId && !session.finished) {
      viewer.focus();
      return null;
    }
    // A menu or keyboard activation may have no preceding pointer intent.
    // Launch the renderer while the owner resolves the deck.
    const lookup = scheduler("schedulerDeck", { deckId });
    viewer.prepare();
    const deck = await lookup;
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
  async function prepareNext(s: StudySession, committed: number) {
    // Only Anki knows which card follows a committed grade or burial.
    const next = await scheduler("schedulerQueue", { deckId: s.deck.id, runtime: "browser" });
    if (session !== s || committed !== revision) return;
    if (!next) return null;
    const [frame, face] = await Promise.all([
      openFrame(),
      scheduler("previewFace", {
        cardId: next.cardId,
        side: "question",
        typedAnswer: "",
        includeAnswer: true,
      }),
    ]);
    if (session !== s || committed !== revision) return;
    return { card: next, face: { id: next.cardId, frame, card: face } };
  }
  async function advance(input: Commands["gradeStudyCard" | "buryStudyCard"]["input"]) {
    const s = current(input.id);
    const card = s.card;
    if (!card || !s.accepts(input.turn)) throw Error("This card has already changed.");
    const previousRevision = revision;
    const target = { cardId: card.cardId, deckId: s.deck.id, turn: card.turn };
    // Save and prepare in parallel with the feedback. Only presentation (and
    // its answer timer) or the final summary needs to wait for the button.
    const feedback = "rating" in input && input.animateRating ? delay(ratingFeedbackMs) : undefined;
    let prepared: PreparedStudyTurn | undefined;
    advancing = true;
    try {
      const receipt =
        "rating" in input
          ? await scheduler("schedulerGrade", {
              ...target,
              rating: input.rating,
              elapsedMs: Math.floor(performance.now() - s.cardStarted),
            })
          : await scheduler("schedulerBury", target);
      current(input.id);
      if (receipt) s.entries.push(receipt);
      s.previous = card.cardId;
      s.card = undefined;

      // Read failures must never retry a committed rating. A refresh without
      // a payload uses the normal queue read and its existing retry UI.
      const committed = revision;
      const next = await prepareNext(s, committed).catch(() => undefined);
      if (feedback) await feedback;
      if (session === s && revision === committed) {
        if (next === null) await finish(s, false);
        else if (next) prepared = { card: s.present(next.card), face: next.face };
      }
    } finally {
      advancing = false;
      if (session === s && !s.finished) viewer.refresh(prepared);
      if (revision !== previousRevision) refreshWorkspace();
      else refreshInfo();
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
        return queue(input);
      case "applyStudyScheduling": {
        const s = current(input.id);
        const card = s.card;
        if (!card || !s.accepts(input.turn)) throw Error("This card has already changed.");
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
      case "gradeStudyCard":
        return advance(input);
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
  function refresh(fromSync = false) {
    if (fromSync) session?.synced();
    opening = undefined;
    revision++;
    // History notifications precede the mutation response. Rebuilding the
    // deck tree here would put it ahead of the next card on the same owner.
    if (advancing) return;
    viewer.refresh();
    refreshWorkspace();
  }
  return {
    call,
    // A large page can yield to a local grade before its final refresh.
    // Mark the turn immediately so a failed grade cannot replace its face.
    invalidate: () => session?.synced(),
    reset: () => {
      viewer.discard();
      reset();
    },
    refresh,
  };
}
