import { request } from "../../lib/api";
import { useBrowserDetails } from "./use-note-fields";

const loadNotes = (ids: Set<number>, signal?: AbortSignal) =>
  request("batchTagSummary", { noteIds: [...ids] }, signal);
const loadCards = (ids: Set<number>, signal?: AbortSignal) =>
  request("batchTagSummary", { cardIds: [...ids] }, signal);
const loadNote = (id: number, signal?: AbortSignal) =>
  request("batchTagSummary", { noteIds: [id] }, signal);
const loadCard = (id: number, signal?: AbortSignal) =>
  request("batchTagSummary", { cardIds: [id] }, signal);

export function useRowTagSummary(mode: "cards" | "notes", id: number, revision: number) {
  return useBrowserDetails(mode === "cards" ? loadCard : loadNote, id, revision);
}

export function useTagSummary(mode: "cards" | "notes", ids: Set<number>, revision: number) {
  return useBrowserDetails(mode === "cards" ? loadCards : loadNotes, ids, revision);
}
