import { TableBody } from "@orbit/ui/components/ui/table";
import type { ReactNode } from "react";
import { ContextMenuTrigger } from "@orbit/ui/components/ui/context-menu";
import { openKeyboardContextMenu } from "../../lib/context-menu-keyboard";

interface RowMenuBodyProps {
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function RowMenuBody({ children }: RowMenuBodyProps) {
  return (
    <ContextMenuTrigger render={<TableBody />} onKeyDown={openKeyboardContextMenu}>
      {children}
    </ContextMenuTrigger>
  );
}
