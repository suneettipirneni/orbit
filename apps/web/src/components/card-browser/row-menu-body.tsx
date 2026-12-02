import { TableBody } from "@orbit/ui/components/ui/table";
import type { ReactNode } from "react";
import { ContextMenuTrigger } from "@orbit/ui/components/ui/context-menu";
import { openKeyboardContextMenu } from "../../lib/context-menu-keyboard";

export function RowMenuBody({ children }: { children: ReactNode }) {
  return (
    <ContextMenuTrigger render={<TableBody />} onKeyDown={openKeyboardContextMenu}>
      {children}
    </ContextMenuTrigger>
  );
}
