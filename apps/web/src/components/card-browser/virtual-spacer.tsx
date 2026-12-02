import { TableCell, TableRow } from "@orbit/ui/components/ui/table";
export function VirtualSpacer({ height, columns }: { height: number; columns: number }) {
  return height > 0 ? (
    <TableRow aria-hidden="true" className="border-0 hover:bg-transparent">
      <TableCell colSpan={columns} style={{ height, padding: 0, border: 0 }} />
    </TableRow>
  ) : null;
}
