import { Ellipsis, RotateCcw, Sigma, Trash2 } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@orbit/ui/components/ui/dropdown-menu";

export function TypeActions({
  latex,
  restore,
  remove,
}: {
  restore: () => void;
  latex: () => void;
  remove: () => void;
}) {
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
