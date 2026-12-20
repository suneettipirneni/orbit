import { TableCell, TableRow } from "@orbit/ui/components/ui/table";
interface VirtualSpacerProps {
  /** Vertical extent available for layout. */
  height: number;
  /** Number of columns in the current scope. */
  columns: number;
}

export function VirtualSpacer({ height, columns }: VirtualSpacerProps) {
  return height > 0 ? (
    <TableRow aria-hidden="true" className="border-0 hover:bg-transparent">
      <TableCell colSpan={columns} style={{ height, padding: 0, border: 0 }} />
    </TableRow>
  ) : null;
}
