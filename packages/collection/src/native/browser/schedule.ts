import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CoreCollection } from "@orbit/anki.js";
import type { Commands } from "@orbit/contracts";
import { selectedIds } from "./selection.ts";
import {
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
  currentUndo,
} from "../editor/tickets.ts";

type Change = Commands["scheduleCards"]["input"]["change"];
interface Batch extends UndoReceipt {
  /** Identifiers included in this selection. */
  ids: number[];
  /** Content fingerprint used to detect changes. */
  digest: string;
  /** Number of items represented by this entry. */
  count: number;
  /** Outcome recorded when applying the change. */
  applied?: Change;
}
function snapshot(core: CoreCollection, ids: number[]) {
  const rows = core.query(
    `select id,type,odid,queue,due,ivl,reps,lapses,did,odue,left,factor,data from cards
    where id in (select value from json_each(?)) order by id`,
    [JSON.stringify(ids)],
  );
  if (rows.length !== ids.length)
    throw Error("Some selected cards no longer exist. Select the cards again.");
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  const eligible = new Set<number>();
  for (const [id, type, odid] of rows) {
    counts[Number(type)]++;
    if (Number(type) === 0 && Number(odid) === 0) eligible.add(Number(id));
  }
  return {
    digest: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    counts,
    eligible,
  };
}
function apply(core: CoreCollection, cardIds: number[], eligible: Set<number>, change: Change) {
  switch (change.action) {
    case "due": {
      try {
        core.invoke("SetDueDate", {
          cardIds,
          days: change.days.trim(),
          configKey: { key: "SET_DUE_BROWSER" },
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ANKI_INVALID_INPUT") throw error;
        throw Error("Enter a day offset or range, such as 0, 7! or 3-7.");
      }
      break;
    }
    case "reset":
      core.invoke("ScheduleCardsAsNew", {
        cardIds,
        log: true,
        restorePosition: change.restorePosition,
        resetCounts: change.resetCounts,
        context: "BROWSER",
      });
      break;
    case "grade":
      core.invoke("GradeNow", { cardIds, rating: change.rating.toUpperCase() });
      break;
    case "reposition": {
      if (!eligible.size) throw Error("Select a new card outside a filtered deck to reposition.");
      return core.invoke<{ count: number }>("SortCards", {
        cardIds: cardIds.filter((id) => eligible.has(id)),
        startingFrom: change.start,
        stepSize: change.step,
        randomize: change.random,
        shiftExisting: change.shift,
      }).count;
    }
    default:
      throw Error("Choose a scheduling action.");
  }
  return cardIds.length;
}
export function scheduleCommands(core: CoreCollection) {
  const undo = operationTickets<Batch>("Scheduling");
  return {
    scheduleScope({
      cardIds,
    }: Commands["scheduleScope"]["input"]): Commands["scheduleScope"]["output"] {
      const ids = selectedIds(cardIds);
      const { digest, counts, eligible } = snapshot(core, ids);
      const [[min, max]] = core.query(
        "select min(due),max(due) from cards where type=0 and odid=0",
      );
      const { restorePosition, resetCounts } = core.invoke<{
        restorePosition: boolean;
        resetCounts: boolean;
      }>("ScheduleCardsAsNewDefaults", { context: "BROWSER" });
      const { random, shift } = core.invoke<{ random: boolean; shift: boolean }>(
        "RepositionDefaults",
      );
      const days = core.invoke<{ val: string }>("GetConfigString", { key: "SET_DUE_BROWSER" }).val;
      return {
        ticket: undo.issue({ ids, digest, count: 0 }),
        states: counts,
        eligible: eligible.size,
        top: Math.max(0, Number(min)),
        bottom: Number(max),
        days,
        restorePosition,
        resetCounts,
        random,
        shift,
      };
    },
    scheduleCards({ ticket, change }: Commands["scheduleCards"]["input"]) {
      const batch = undo.get(ticket);
      if (batch.applied) {
        if (!isDeepStrictEqual(batch.applied, change) || batch.undone)
          throw Error("This scheduling action was already applied. Reopen Scheduling.");
        return { count: batch.count, canUndo: currentUndo(core, batch) };
      }
      const { digest, eligible } = snapshot(core, batch.ids);
      if (digest !== batch.digest)
        throw Error("The selected schedules changed. Reopen Scheduling to review them.");
      const before = undoStatus(core).lastStep;
      batch.count = apply(core, batch.ids, eligible, change);
      batch.applied = { ...change };
      const after = undoStatus(core);
      if (after.undo && before !== after.lastStep) batch.undoStatus = after;
      return { count: batch.count, canUndo: batch.undoStatus !== undefined };
    },
    undoSchedule: ({ ticket }: Commands["undoSchedule"]["input"]) =>
      undoTicket(core, undo.get(ticket)),
  };
}
