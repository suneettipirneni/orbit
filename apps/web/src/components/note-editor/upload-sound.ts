import { attachment } from "../../lib/api";
import { soundChip } from "./sound-tags";
export async function uploadSound(file: File) {
  if (file.size > 100 * 1024 * 1024) throw new Error("Choose a media file under 100 MiB.");
  const response = await attachment(file.name, file);
  const { name } = (await response.json()) as { name: string };
  return soundChip(name).outerHTML;
}
