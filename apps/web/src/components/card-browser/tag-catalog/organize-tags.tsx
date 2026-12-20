import { useReducer, useRef, type DragEvent } from "react";
import { FolderTree, Search, Tags } from "lucide-react";
import { movableTagBranches } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { TagBranchChoice } from "./tag-branch-choice";
import { InputGroup, InputGroupInput, InputGroupAddon } from "@orbit/ui/components/ui/input-group";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";

interface State {
  /** Items checked for the next action. */
  checked: string[];
  /** Search expression used to select matching records. */
  query: string;
  /** Whether a selection is in progress. */
  choosing: boolean;
  /** Item currently being dragged. */
  dragging: string[];
  /** Identifier of the current drop target. */
  over: string | null;
  /** Maximum number of matching entries to include. */
  limit: number;
}
const initial: State = {
  checked: [],
  query: "",
  choosing: false,
  dragging: [],
  over: null,
  limit: 80,
};

interface OrganizeTagsProps {
  /** Names available for selection. */
  names: string[];
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Moves the selection to its new location. */
  move: (sources: string[], parent: string) => Promise<boolean>;
}

export function OrganizeTags({ names, busy, move }: OrganizeTagsProps) {
  const [s, patch] = useReducer(
    (prev: State, update: Partial<State>) => ({ ...prev, ...update }),
    initial,
  );
  const input = useRef<HTMLInputElement>(null);
  const checked = s.checked.filter((name) => names.includes(name));
  const matching = names.filter((name) =>
    name.toLowerCase().includes(s.query.trim().toLowerCase()),
  );
  const sources = s.dragging.length ? s.dragging : checked;
  function check(name: string, on: boolean) {
    patch({ checked: on ? [...checked, name] : checked.filter((n) => n !== name) });
  }
  function start(event: DragEvent, name: string) {
    const moving = checked.includes(name) ? checked : [name];
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-orbit-tag", name);
    patch({ dragging: moving, over: null });
  }
  async function commit(parent: string) {
    if (busy || !movableTagBranches(sources, parent).length) return;
    if (await move(sources, parent)) {
      patch(initial);
      input.current?.focus();
    }
  }
  function target(parent: string) {
    const movable = !busy && !!s.dragging.length && !!movableTagBranches(s.dragging, parent).length;
    return {
      onDragOver(event: DragEvent) {
        if (!movable) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (s.over !== parent) patch({ over: parent });
      },
      onDragLeave(event: DragEvent) {
        if (
          s.over === parent &&
          !(
            event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
          )
        )
          patch({ over: null });
      },
      onDrop(event: DragEvent) {
        if (!movable) return;
        event.preventDefault();
        void commit(parent);
        patch({ dragging: [], over: null });
      },
      "data-drop-target": s.over === parent,
    };
  }
  function chooseDestination(choosing: boolean) {
    patch({ choosing, query: "", limit: 80 });
    input.current?.focus();
  }
  return (
    <div className="grid min-w-0 gap-3">
      <p className="text-control text-muted-foreground" role="status">
        {s.choosing
          ? "Choose a new parent for the selected tags."
          : "Drag branches onto a parent, or select tags and choose Move to."}
      </p>
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          ref={input}
          type="search"
          aria-label={s.choosing ? "Find a parent tag" : "Find branches"}
          placeholder={s.choosing ? "Find a parent tag…" : "Find branches…"}
          value={s.query}
          onChange={(e) => patch({ query: e.target.value, limit: 80 })}
        />
      </InputGroup>
      <div className="overflow-hidden rounded-md border">
        <div {...target("")} className="border-b bg-muted/40 data-[drop-target=true]:bg-accent">
          {s.choosing ? (
            <Button
              className="w-full justify-start"
              size="sm"
              variant="ghost"
              disabled={busy || !movableTagBranches(checked, "").length}
              action={() => commit("")}
            >
              <FolderTree />
              Top level
            </Button>
          ) : (
            <div
              className="flex items-center gap-2 px-2.5 py-1.5 text-control font-medium"
              data-tag-root=""
            >
              <FolderTree className="size-3.5" />
              Top level
            </div>
          )}
        </div>
        <ul
          aria-label={s.choosing ? "Destination tags" : "Tag branches"}
          className="max-h-[min(35dvh,17rem)] overflow-y-auto overscroll-contain"
        >
          {matching.slice(0, s.limit).map((name) => {
            const selected = checked.includes(name);
            return (
              <li
                key={name}
                {...target(name)}
                draggable={!busy && !s.choosing}
                data-tag-path={name}
                onDragStart={(event) => start(event, name)}
                onDragEnd={() => patch({ dragging: [], over: null })}
                className="border-b last:border-0 data-[drop-target=true]:bg-accent"
              >
                {s.choosing ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={busy || !movableTagBranches(checked, name).length}
                    action={() => commit(name)}
                  >
                    <Tags />
                    <span className="truncate">{name}</span>
                  </Button>
                ) : (
                  <TagBranchChoice
                    name={name}
                    selected={selected}
                    busy={busy}
                    filtered={!!s.query}
                    check={check}
                  />
                )}
              </li>
            );
          })}
          {!matching.length && (
            <li className="p-3 text-control text-muted-foreground">
              {names.length ? "No matching tags." : "No tags in this collection."}
            </li>
          )}
          {s.limit < matching.length && (
            <li>
              <Button
                size="sm"
                variant="ghost"
                className="w-full"
                onClick={() => patch({ limit: s.limit + 80 })}
              >
                Show more tags
              </Button>
            </li>
          )}
        </ul>
      </div>
      <DialogFooter className="flex-row items-center justify-between">
        <span className="mr-auto text-control tabular-nums text-muted-foreground">
          {checked.length} selected
        </span>
        {s.choosing ? (
          <Button variant="outline" disabled={busy} onClick={() => chooseDestination(false)}>
            Back
          </Button>
        ) : (
          <Button disabled={busy || !checked.length} onClick={() => chooseDestination(true)}>
            Move to…
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}
