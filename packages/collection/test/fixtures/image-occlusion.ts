import { openCollection } from "@orbit/anki.js";

interface NativeMaskNote {
  /** Content above the main body. */
  header: string;
  /** Encoded source image for the occlusion editor. */
  imageData: string;
  /** Masks applied to the source image. */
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
