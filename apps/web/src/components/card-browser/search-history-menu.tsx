import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import type { RefObject } from "react";
import { History } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@orbit/ui/components/ui/dropdown-menu";
import { InputGroupButton } from "@orbit/ui/components/ui/input-group";
import type { useSearchHistory } from "./use-search-history";

interface Props {
  history: ReturnType<typeof useSearchHistory>["history"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  input: RefObject<HTMLInputElement | null>;
  onSearch: (query: string) => void;
}
export function SearchHistoryMenu({ history, open, onOpenChange, input, onSearch }: Props) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <InputGroupButton
            size="icon-xs"
            aria-label="Recent searches"
            title="Recent searches (↓)"
          />
        }
      >
        <History />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label="Recent searches"
        align="end"
        className="w-64 max-w-[calc(100vw-16px)]"
        finalFocus={input}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>Recent searches</DropdownMenuLabel>
          <Read
            source={history}
            fallback={
              <DropdownMenuItem disabled>
                <Skeleton role="status" aria-label="Loading recent searches" className="h-3 w-28" />
              </DropdownMenuItem>
            }
            failure={(error) => <DropdownMenuItem disabled>{error}</DropdownMenuItem>}
          >
            {(entries) =>
              entries.length ? (
                entries.map((query) => (
                  <DropdownMenuItem key={query} onClick={() => onSearch(query)}>
                    <span className="truncate" title={query}>
                      {query}
                    </span>
                  </DropdownMenuItem>
                ))
              ) : (
                <DropdownMenuItem disabled>No recent searches</DropdownMenuItem>
              )
            }
          </Read>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
