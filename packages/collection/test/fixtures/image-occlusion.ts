import { openCollection } from "@orbit/anki-core";

interface NativeMaskNote {
  header: string;
  imageData: string;
  occlusions: {
    ordinal: number;
    shapes: { shape: string; properties: { name: string; value: string }[] }[];
  }[];
}
export function createProfileWithoutOcclusion(path: string) {
  using core = openCollection(path, { create: true });
  const existing = core.query("SELECT id FROM notetypes WHERE name='Image Occlusion'")[0];
  if (existing) core.invoke("RemoveNotetype", { ntid: existing[0] });
}
export function readOcclusionNotes(path: string) {
  using core = openCollection(path);
  return core
    .query("SELECT nid, count(*) FROM cards GROUP BY nid ORDER BY nid")
    .map(([nid, count]) => {
      const { note } = core.invoke<{ note: NativeMaskNote }>("GetImageOcclusionNote", {
        noteId: nid,
      });
      return { ...note, cardCount: Number(count) };
    });
}
