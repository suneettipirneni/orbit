import { useState, type ReactElement } from "react";
import { FolderPen, Tags } from "lucide-react";
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
} from "@orbit/ui/components/ui/context-menu";
import type { SourceNode } from "./source-nodes";
import { openKeyboardContextMenu } from "../../../lib/context-menu-keyboard";

export function SourceContextMenu({
  node,
  children,
  manage,
}: {
  node: SourceNode;
  children: ReactElement;
  manage?: (node: SourceNode, trigger: HTMLElement) => void;
}) {
  const [opening, setOpening] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  if (!manage || (node.deckId === undefined && node.term?.kind !== "tag")) return children;
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (open) setOpening(false);
      }}
    >
      <ContextMenuTrigger render={children} ref={setTrigger} onKeyDown={openKeyboardContextMenu} />
      <ContextMenuContent finalFocus={opening ? false : undefined}>
        <ContextMenuGroup>
          <ContextMenuItem
            onClick={() => {
              if (!trigger) return;
              setOpening(true);
              manage(node, trigger);
            }}
          >
            {node.deckId !== undefined ? <FolderPen /> : <Tags />}
            {node.deckId !== undefined ? "Organize deck…" : "Manage tag…"}
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuContent>
    </ContextMenu>
  );
}
