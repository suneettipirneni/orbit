import { Cover } from "./custom-cover";
import { useDeckCover } from "./use-library";

export function DeckMark({ name, width }: { name: string; width: number }) {
  const path = name.replaceAll(" › ", "::");
  const art = useDeckCover(path);
  return <Cover name={path} art={art} width={width} />;
}
