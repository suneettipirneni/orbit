import type { BrowserWindow } from "electron";
import { setTimeout as delay } from "node:timers/promises";
import { ratingFeedbackMs } from "@orbit/contracts/study-review";
import { StudySession, studyActions } from "@orbit/api";
import type { Call, Commands, PreparedStudyTurn, ReviewCardPosition } from "@orbit/contracts";
import type { reviewSummaryWindow } from "./review-summary-window.ts";
import { studyReviewWindow } from "./study-review-window.ts";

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
  const turns = studyActions(scheduler, openFrame);
  let session: StudySession | undefined;
  let advancing: { refreshWorkspace: boolean } | undefined;
  let revision = 0;
  let localRevision = 0;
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
    const read = turns.queue(s);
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
    const card = await (first?.id === id ? first.read : turns.queue(s));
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
  async function advance(input: Commands["gradeStudyCard" | "buryStudyCard"]["input"]) {
    const s = current(input.id);
    // Save and prepare in parallel with the feedback. Only presentation (and
    // its answer timer) or the final summary needs to wait for the button.
    const feedback = "rating" in input && input.animateRating ? delay(ratingFeedbackMs) : undefined;
    let prepared: PreparedStudyTurn | undefined;
    advancing = { refreshWorkspace: false };
    try {
      await turns.commit(s, input);
      current(input.id);

      // Read failures must never retry a committed rating. A refresh without
      // a payload uses the normal queue read and its existing retry UI.
      // Only replicated writes pass through the scheduler's dependency
      // check. A local editor or profile change still forces a fresh read.
      const committed = localRevision;
      const next = await turns
        .prepare(
          s,
          () => revision,
          () => session === s && localRevision === committed,
          feedback,
        )
        .catch(() => undefined);
      if (session === s && localRevision === committed) {
        if (next === null) await finish(s, false);
        else prepared = next;
      }
    } finally {
      const refreshAfterGrade = advancing.refreshWorkspace;
      advancing = undefined;
      if (session === s && !s.finished) viewer.refresh(prepared);
      if (refreshAfterGrade) refreshWorkspace();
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
    if (input.action === "browse") {
      const query = await turns.browse(s, input.rating);
      current(input.id);
      workspaceEvent("browse", query);
      return null;
    }
    if (input.action === "undo") {
      await turns.undo(s, () => current(input.id));
      current(input.id);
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
        const ready = await turns.transform(s, input);
        current(input.id);
        return ready;
      }
      case "studyGradeResult":
        return session?.gradeResult(input) ?? null;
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
      case "reviewSummary":
        return turns.summary(current());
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
    "studyGradeResult",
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
  // Coalesce workspace changes until the next face is ready. A background
  // note edit should neither revalidate the turn nor put a deck tree read
  // ahead of the grade on the collection owner.
  function updateWorkspace() {
    if (advancing) advancing.refreshWorkspace = true;
    else refreshWorkspace();
  }
  function refresh(fromSync = false) {
    if (fromSync) session?.synced();
    else localRevision++;
    opening = undefined;
    revision++;
    if (!advancing) viewer.refresh();
    updateWorkspace();
  }
  return {
    call,
    // A large page can yield to a local grade before its final refresh.
    // Mark the turn immediately so a failed grade cannot replace its face.
    invalidate: () => session?.synced(),
    updateWorkspace,
    reset: () => {
      viewer.discard();
      reset();
    },
    refresh,
  };
}
