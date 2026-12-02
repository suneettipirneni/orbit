import { useEffect, useReducer, useRef } from "react";
import type { Commands } from "@orbit/contracts";
import { request } from "../../lib/api";
import type { StudyCard } from "./use-study-queue";

type Result = { turn: string; intervals?: string[]; error?: string };
export function useStudyScheduling(id: string, card: StudyCard) {
  const [result, update] = useReducer(
    (_state: Result | undefined, next: Result) => next,
    undefined,
  );
  const accepting = useRef<string | undefined>(undefined);
  const pending = !!card.schedulingProgram && result?.turn !== card.turn;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(
      () =>
        update({
          turn: card.turn,
          error:
            "Custom scheduling did not finish. Edit the rules or reopen this review to try again.",
        }),
      10000,
    );
    return () => window.clearTimeout(timer);
  }, [pending, card.turn]);
  return {
    ready: !card.schedulingProgram || (result?.turn === card.turn && !!result.intervals),
    intervals: result?.turn === card.turn && result.intervals ? result.intervals : card.intervals,
    error: result?.turn === card.turn ? result.error : undefined,
    scheduling: card.schedulingProgram
      ? { turn: card.turn, program: card.schedulingProgram }
      : undefined,
    fail(error: string) {
      update({ turn: card.turn, error });
    },
    async accept(states: unknown) {
      if (accepting.current === card.turn) return;
      accepting.current = card.turn;
      try {
        const ready = await request("applyStudyScheduling", {
          id,
          turn: card.turn,
          states: states as Commands["applyStudyScheduling"]["input"]["states"],
        });
        update({ turn: card.turn, intervals: ready.intervals });
      } catch (error) {
        update({
          turn: card.turn,
          error: error instanceof Error ? error.message : "Custom scheduling failed.",
        });
      }
    },
  };
}
