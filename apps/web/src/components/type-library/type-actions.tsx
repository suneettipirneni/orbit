import { Ellipsis, RotateCcw, Sigma, Trash2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@orbit/ui/components/ui/dropdown-menu";

interface TypeActionsProps {
  /** Restores the selected item. */
  restore: () => void;
  /** Opens the LaTeX settings for this note type. */
  latex: () => void;
  /** Removes the current item. */
  remove: () => void;
}

export function TypeActions({ latex, restore, remove }: TypeActionsProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Note type actions"
        render={<Button variant="ghost" size="icon-sm" />}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={latex}>
          <Sigma />
          LaTeX settings
        </DropdownMenuItem>
        <DropdownMenuItem onClick={restore}>
          <RotateCcw />
          Restore defaults
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={remove}>
          <Trash2 />
          Delete note type
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
