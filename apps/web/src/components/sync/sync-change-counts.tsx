import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import type { CollectionTransfer } from "@orbit/contracts";

export function SyncChangeCounts({
  counts,
}: {
  counts: NonNullable<CollectionTransfer["counts"]>;
}) {
  return (
    <Table aria-label="Collection changes" className="min-w-0 table-auto tabular-nums">
      <TableHeader>
        <TableRow>
          <TableHead className="h-6 pl-0">Change</TableHead>
          <TableHead className="h-6 text-right">Sent</TableHead>
          <TableHead className="h-6 pr-0 text-right">Received</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {(["added", "removed"] as const).map((kind) => (
          <TableRow key={kind}>
            <TableHead scope="row" className="h-6 pl-0">
              {kind === "added" ? "Added or modified" : "Removed"}
            </TableHead>
            <TableCell className="py-0 text-right">{counts[kind][0]}</TableCell>
            <TableCell className="py-0 pr-0 text-right">{counts[kind][1]}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
