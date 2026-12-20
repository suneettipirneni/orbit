import { useState, type ReactNode } from "react";
import { Layers2, Replace, ScanSearch, SlidersHorizontal, Tags } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@orbit/ui/components/ui/dropdown-menu";

export const searchOptionsTrigger = () => document.getElementById("search-options-trigger");

interface SearchOptionsProps {
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function SearchOptions({ disabled, children }: SearchOptionsProps) {
  const [opening, setOpening] = useState(false);
  function command(id: string) {
    setOpening(true);
    document.getElementById(id)?.click();
  }
  function study(second: boolean) {
    setOpening(true);
    window.dispatchEvent(new CustomEvent("orbit:studySearch", { detail: second }));
  }
  return (
    <>
      {/* Keep the native workspace command targets mounted outside the popup. */}
      <div hidden>{children}</div>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) setOpening(false);
        }}
      >
        <DropdownMenuTrigger
          id="search-options-trigger"
          disabled={disabled}
          aria-label="Search options"
          title="Search options"
          render={<Button variant="ghost" size="icon" />}
        >
          <SlidersHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="min-w-56"
          finalFocus={opening ? false : undefined}
        >
          <DropdownMenuItem onClick={() => command("open-replace")}>
            <Replace /> Find and replace…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => command("find-duplicates")}>
            <ScanSearch /> Find duplicates…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => command("manage-tags")}>
            <Tags /> Manage tags…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={(event) => study(event.altKey)}>
            <Layers2 /> Create filtered deck…
          </DropdownMenuItem>
          <DropdownMenuItem inset onClick={() => study(true)}>
            Use search as second filter…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
