import { useCollectionWindow } from "../../../lib/use-collection-window";
import { useRef } from "react";
import {
  ListChecks,
  BookOpen,
  FolderOpen,
  Bookmark,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Flag,
  Layers2,
  Tags,
} from "lucide-react";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@orbit/ui/components/ui/sidebar";
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { DeckMark } from "../../deck-library/deck-mark";
import { CardFlag } from "../card-flag";
import type { SourceRow, SourceNode } from "./source-nodes";
import { SourceContextMenu } from "./source-context-menu";
import { useSourceDrag, type MoveSource } from "./use-source-drag";
import { Toggle } from "@orbit/ui/components/ui/toggle";
const icons = {
  saved: Bookmark,
  sets: FolderOpen,
  today: CalendarDays,
  states: CircleDot,
  flags: Flag,
  decks: Layers2,
  types: BookOpen,
  tags: Tags,
};
interface SourceTreeProps {
  /** Rows in display order. */
  rows: SourceRow[];
  /** Switches the current selection or visibility. */
  toggle: (key: string) => void;
  /** Reports the chosen item to the owner. */
  choose: (node: SourceNode, event: MouseEvent) => void;
  /** Current selection in the source tree. */
  selected?: string;
  /** Whether the current list is filtered. */
  filtering: boolean;
  /** Opens management actions for the selected source. */
  manage?: (node: SourceNode, trigger: HTMLElement) => void;
  /** Moves a source within the tree. */
  move?: MoveSource;
}

export function SourceTree({
  rows,
  toggle,
  choose,
  selected,
  filtering,
  manage,
  move,
}: SourceTreeProps) {
  const [selecting, setSelecting] = useState(false);
  const [branches, setBranches] = useState<SourceNode[]>([]);
  const drag = useSourceDrag(
    move
      ? (sources, target) => {
          move(sources, target);
          setBranches([]);
        }
      : undefined,
    selecting ? branches : [],
  );
  const [focused, setFocused] = useState("");
  const stop = rows.some(
    (r) => r.node.key === focused && (r.node.term || r.node.setId || r.node.children?.length),
  )
    ? focused
    : rows.find((row) => row.node.term || row.node.setId || row.node.children?.length)?.node.key;
  const list = useRef<HTMLUListElement>(null);
  const rowKey = (index: number) => rows[index].node.key;
  const windowed = useCollectionWindow(
    list,
    '[data-slot="sidebar-content"]',
    rows.length,
    28,
    rowKey,
    rows.findIndex((row) => row.node.key === stop),
  );
  function keyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    const { node, expanded, parent } = rows[index];
    let next = index;
    if (e.key === "ArrowDown") next++;
    else if (e.key === "ArrowUp") next--;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else if (e.key === "ArrowRight" && node.children?.length) {
      if (expanded) next++;
      else toggle(node.key);
    } else if (e.key === "ArrowLeft") {
      if (expanded && !filtering) toggle(node.key);
      else if (parent) next = rows.findIndex((r) => r.node.key === parent);
    } else return;
    e.preventDefault();
    const delta = e.key === "End" || e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1;
    while (
      rows[next] &&
      !rows[next].node.term &&
      !rows[next].node.setId &&
      !rows[next].node.children?.length
    )
      next += delta;
    windowed.focus(next);
  }
  return (
    <>
      {move && (
        <Toggle
          size="sm"
          pressed={selecting}
          onPressedChange={(value) => {
            setSelecting(value);
            setBranches([]);
          }}
          className="source-select justify-start text-caption text-muted-foreground"
          aria-label="Select branches to move"
        >
          <ListChecks aria-hidden="true" />
          {selecting ? `${branches.length} selected · Done` : "Select branches"}
        </Toggle>
      )}
      {selecting && (
        <p className="px-2 text-caption text-muted-foreground">
          Select decks or tags, then drag one selected branch to a parent.
        </p>
      )}
      <SourceContextMenu rows={rows} manage={manage}>
        <SidebarMenu
          ref={list}
          role="tree"
          aria-label="Browser sources"
          aria-multiselectable={selecting || undefined}
        >
          {windowed.visible.map(({ index: i, gap }) => {
            const { node, depth, expanded, category } = rows[i];
            const branch = !!node.children?.length;
            const Arrow = expanded ? ChevronDown : ChevronRight;
            const Icon = icons[category];
            return (
              <SidebarMenuItem
                role="none"
                key={node.key}
                ref={windowed.measure}
                data-index={i}
                style={{ marginTop: gap }}
              >
                <SidebarMenuButton
                  {...drag.props(node)}
                  data-row-focus=""
                  role="treeitem"
                  size="sm"
                  aria-label={node.label}
                  aria-level={depth + 1}
                  aria-expanded={branch ? expanded : undefined}
                  aria-selected={
                    selecting
                      ? branches.some((item) => item.key === node.key)
                      : node.key === selected
                  }
                  isActive={
                    (selecting
                      ? branches.some((item) => item.key === node.key)
                      : node.key === selected) || node.key === drag.over
                  }
                  tabIndex={node.key === stop ? 0 : -1}
                  onFocus={() => setFocused(node.key)}
                  onKeyDown={(e) => keyDown(e, i)}
                  disabled={!node.term && !node.setId && !branch}
                  style={
                    depth
                      ? {
                          paddingInlineStart: `calc(var(--source-indent) + ${Math.min(depth - 1, 4) * 12}px)`,
                        }
                      : undefined
                  }
                  title={node.label}
                  onClick={(e) => {
                    if (
                      branch &&
                      !filtering &&
                      e.target instanceof Element &&
                      e.target.closest("[data-disclosure]")
                    ) {
                      toggle(node.key);
                      return;
                    }
                    if (selecting && (node.deckId !== undefined || node.term?.kind === "tag")) {
                      setBranches((current) =>
                        current.some((item) => item.key === node.key)
                          ? current.filter((item) => item.key !== node.key)
                          : [
                              ...current.filter(
                                (item) =>
                                  (item.deckId !== undefined) === (node.deckId !== undefined),
                              ),
                              node,
                            ],
                      );
                      return;
                    }
                    if (node.term || node.setId) choose(node, e);
                    else if (!filtering) toggle(node.key);
                  }}
                >
                  {depth === 0 ? (
                    <Icon />
                  ) : node.deckId !== undefined && node.term?.kind === "deck" ? (
                    <DeckMark name={node.term.value} />
                  ) : node.flag !== undefined ? (
                    <CardFlag index={node.flag} />
                  ) : null}
                  <span className="truncate">{node.label}</span>
                  {branch && !filtering && (
                    <span
                      data-disclosure=""
                      aria-hidden="true"
                      title={(expanded ? "Collapse " : "Expand ") + node.label}
                      className="ml-auto grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted"
                    >
                      <Arrow />
                    </span>
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
          {windowed.bottom > 0 && <li aria-hidden="true" style={{ height: windowed.bottom }} />}
        </SidebarMenu>
      </SourceContextMenu>
    </>
  );
}
