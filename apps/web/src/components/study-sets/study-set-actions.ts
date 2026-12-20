import type { Commands, SetScope } from "@orbit/contracts";
import { request } from "../../lib/api";

export type Info = Commands["studySets"]["output"];
export type Source = Commands["studySetCards"]["output"] & SetScope & { prefix: string };
export type StudySetEntry = Source | "new";
export async function loadStudySet(
  collectionId: string,
  scope: SetScope,
  signal?: AbortSignal,
): Promise<Source> {
  const data = await request("studySetCards", { collectionId, ...scope }, signal);
  return { ...scope, ...data, prefix: "cid:" + (data.ids.join(",") || "0") };
}
export function shareCards(
  { profile, collectionId }: Pick<Info, "profile" | "collectionId">,
  name: string,
  ids: number[],
) {
  return request("exportFile", {
    profile,
    format: "ankipatch",
    selection: { mode: "cards", ids },
    include: [],
    patch: { name, exact: false, collectionId },
  });
}
