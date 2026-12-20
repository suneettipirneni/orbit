import { Cover } from "./custom-cover";
import { useDeckCover } from "./use-library";

interface DeckMarkProps {
  /** Deck name used to resolve its path and artwork. */
  name: string;
  /** Horizontal extent available for layout. */
  width: number;
}

export function DeckMark({ name, width }: DeckMarkProps) {
  const path = name.replaceAll(" › ", "::");
  const art = useDeckCover(path);
  return <Cover name={path} art={art} width={width} />;
}
