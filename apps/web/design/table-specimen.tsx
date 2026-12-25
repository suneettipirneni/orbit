import { useRowMotion } from "@orbit/ui/hooks/use-row-motion";
import { useState } from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMeasure,
  TableRow,
} from "@orbit/ui/components/ui/table";

const decks = [
  { name: "Astronomy", count: 46, correct: 41 },
  { name: "Geography", count: 27, correct: 24 },
  { name: "Music theory", count: 18, correct: 15 },
  { name: "Geology", count: 8, correct: 7 },
  { name: "Natural history", count: 5, correct: 4 },
];
export function TableSpecimen() {
  const motion = useRowMotion();
  const [ascending, setAscending] = useState(false);
  const [selected, select] = useState(decks[1].name);
  return (
    <div className="@container overflow-hidden rounded-control border">
      <Table aria-label="Sample review counts" viewport={{ className: "max-h-40" }}>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Deck</TableHead>
            <TableHead scope="col" data-numeric aria-sort={ascending ? "ascending" : "descending"}>
              <Button
                variant="ghost"
                size="xs"
                className="px-0"
                onClick={() => {
                  motion.beforeReorder();
                  setAscending(!ascending);
                }}
              >
                {ascending ? <ChevronUp /> : <ChevronDown />} Reviews
              </Button>
            </TableHead>
            <TableHead scope="col" data-numeric>
              Correct
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody ref={motion.body}>
          {(ascending ? decks.toReversed() : decks).map(({ name, count, correct }) => (
            <TableRow
              key={name}
              data-state={selected === name ? "selected" : undefined}
              onClick={() => select(name)}
            >
              <TableHead scope="row">
                <Button variant="ghost" size="xs" className="px-0" aria-pressed={selected === name}>
                  {name}
                </Button>
              </TableHead>
              <TableCell data-numeric className="py-0">
                <TableMeasure value={count} max={decks[0].count}>
                  {count}
                </TableMeasure>
              </TableCell>
              <TableCell data-numeric className="py-0">
                {correct}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
