import { Button } from "@orbit/ui/button";
import { deckLeaf } from "@orbit/contracts";
import { DeckCover } from "@orbit/ui/components/deck-cover";
import { Pencil } from "lucide-react";
import { useDeckArt } from "./deck-mark";

interface CoverButtonProps {
  /** Full deck path, including parent names. */
  path: string;
  /** Use the larger presentation. */
  large?: boolean;
  /** Opens the customization controls. */
  customize: (trigger: HTMLElement) => void;
}

export function CoverButton({ path, large = false, customize }: CoverButtonProps) {
  const { art } = useDeckArt(path);
  return (
    <Button
      variant="ghost"
      type="button"
      aria-label="Edit deck cover"
      title="Customize deck"
      aria-haspopup="dialog"
      className="cover-button group relative h-auto border-0 p-0 hover:bg-transparent"
      onClick={(event) => customize(event.currentTarget)}
    >
      <DeckCover
        {...art}
        name={deckLeaf(path)}
        large={large}
        className={large ? undefined : "w-8"}
      />
      <span
        className={
          "cover-pencil absolute z-10 grid place-items-center rounded-full text-ink " +
          (large ? "right-0 bottom-1 size-7" : "-right-1 -bottom-1 size-4.5")
        }
      >
        <Pencil aria-hidden="true" className={large ? "size-3" : "size-2.5"} />
      </span>
    </Button>
  );
}
