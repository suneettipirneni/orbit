import { request } from "../../lib/api";
import { useBrowserDetails } from "./use-note-fields";

const loadNotes = (ids: Set<number>) => request("batchTagSummary", { noteIds: [...ids] });
const loadCards = (ids: Set<number>) => request("batchTagSummary", { cardIds: [...ids] });
const loadNote = (id: number) => request("batchTagSummary", { noteIds: [id] });
const loadCard = (id: number) => request("batchTagSummary", { cardIds: [id] });

export function useRowTagSummary(mode: "cards" | "notes", id: number, revision: number) {
  return useBrowserDetails(mode === "cards" ? loadCard : loadNote, id, revision);
}

export function useTagSummary(mode: "cards" | "notes", ids: Set<number>, revision: number) {
  return useBrowserDetails(mode === "cards" ? loadCards : loadNotes, ids, revision);
}
