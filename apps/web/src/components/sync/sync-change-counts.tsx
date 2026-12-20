import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import type { CollectionTransfer } from "@orbit/contracts";

interface SyncChangeCountsProps {
  /** Totals grouped by category. */
  counts: NonNullable<CollectionTransfer["counts"]>;
}

export function SyncChangeCounts({ counts }: SyncChangeCountsProps) {
  return (
    <Table aria-label="Collection changes" className="min-w-0 table-auto tabular-nums">
      <TableHeader>
        <TableRow>
          <TableHead className="h-7">Change</TableHead>
          <TableHead className="h-7 text-right">Sent</TableHead>
          <TableHead className="h-7 text-right">Received</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {(["added", "removed"] as const).map((kind) => (
          <TableRow key={kind}>
            <TableHead scope="row" className="h-7">
              {kind === "added" ? "Added or modified" : "Removed"}
            </TableHead>
            <TableCell className="py-0 text-right">{counts[kind][0]}</TableCell>
            <TableCell className="py-0 text-right">{counts[kind][1]}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
