import { useState, type ReactElement } from "react";
import { FolderPen, Tags } from "lucide-react";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
} from "@orbit/ui/components/ui/context-menu";
import type { SourceNode, SourceRow } from "./source-nodes";
import { openKeyboardContextMenu } from "../../../lib/context-menu-keyboard";

interface SourceContextMenuProps {
  /** Rows in display order. */
  rows: SourceRow[];
  /** Content rendered inside this component. */
  children: ReactElement;
  /** Opens management actions for the selected source. */
  manage?: (node: SourceNode, trigger: HTMLElement) => void;
}

export function SourceContextMenu({ rows, children, manage }: SourceContextMenuProps) {
  const [opening, setOpening] = useState(false);
  // The same virtual tree owns the pointer and keyboard triggers. Resolve
  // the row at open time, then keep its identity even if the list reorders.
  const [target, setTarget] = useState<{ node: SourceNode; trigger: HTMLElement }>();

  return (
    <ContextMenu
      disabled={!manage}
      onOpenChange={(open, details) => {
        if (!open) return;
        const element = details.event.target;
        const trigger =
          element instanceof Element ? element.closest<HTMLElement>('[role="treeitem"]') : null;
        const index = trigger?.closest<HTMLElement>("[data-index]")?.dataset.index;
        const node = index === undefined ? undefined : rows[Number(index)]?.node;
        if (!trigger || !node || (node.deckId === undefined && node.term?.kind !== "tag")) {
          details.cancel();
          return;
        }
        setOpening(false);
        setTarget({ node, trigger });
      }}
    >
      <ContextMenuTrigger render={children} onKeyDown={openKeyboardContextMenu} />
      {target && (
        <ContextMenuContent finalFocus={opening ? false : () => target.trigger}>
          <ContextMenuGroup>
            <ContextMenuItem
              onClick={() => {
                setOpening(true);
                manage?.(target.node, target.trigger);
              }}
            >
              {target.node.deckId !== undefined ? <FolderPen /> : <Tags />}
              {target.node.deckId !== undefined ? "Organize deck…" : "Manage tag…"}
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
