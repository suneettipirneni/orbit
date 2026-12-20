import type { DeckLimits, LimitOverrides } from "@orbit/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@orbit/ui/components/ui/table";
import { Input } from "@orbit/ui/components/ui/input";
import { LimitLoadAdvice, dailyLoadAdvice } from "./limit-load-advice";

export type DraftLimits = Record<keyof LimitOverrides | "presetNew" | "presetReview", string>;
const rows = [
  { label: "Preset", newKey: "presetNew", reviewKey: "presetReview" },
  { label: "This deck", newKey: "deckNew", reviewKey: "deckReview" },
  { label: "Today only", newKey: "todayNew", reviewKey: "todayReview" },
] as const;

interface LimitFieldsProps {
  /** Original limit fields input before local changes. */
  source: DeckLimits;
  /** Unsaved changes being edited. */
  draft: DraftLimits;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Whether the resource is shared with another owner. */
  shared: boolean;
  /** Reports the edited value to the owner. */
  change: (key: keyof DraftLimits, value: string) => void;
}

export function LimitFields({ source, draft, disabled, shared, change }: LimitFieldsProps) {
  const hasLoadAdvice = dailyLoadAdvice(draft).length > 0;
  const defaults: Partial<DraftLimits> = {
    deckNew: draft.presetNew,
    deckReview: draft.presetReview,
    todayNew: draft.deckNew || draft.presetNew,
    todayReview: draft.deckReview || draft.presetReview,
  };
  function control(key: keyof DraftLimits, label: string) {
    const fallback = defaults[key];
    return (
      <Input
        aria-label={label}
        inputMode="numeric"
        autoComplete="off"
        aria-describedby={[
          fallback === undefined ? "preset-usage" : "limit-inheritance",
          hasLoadAdvice && "limit-load-advice",
        ]
          .filter(Boolean)
          .join(" ")}
        placeholder={fallback ? "Use " + fallback : undefined}
        value={draft[key]}
        disabled={disabled}
        onChange={(event) => change(key, event.target.value)}
      />
    );
  }
  return (
    <>
      <p id="preset-usage">
        <strong dir="auto">{source.preset}</strong> preset
        {!shared && (
          <>
            {" "}
            · {source.presetDecks.toLocaleString()} {source.presetDecks === 1 ? "deck" : "decks"}
          </>
        )}
      </p>
      <Table className="limits-table" aria-label="Daily card limits">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="h-7 px-1 first:pl-0">
              Scope
            </TableHead>
            <TableHead scope="col" className="h-7 px-1 first:pl-0">
              New / day
            </TableHead>
            <TableHead scope="col" className="h-7 px-1 first:pl-0">
              Reviews / day
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.label}>
              <TableHead scope="row" className="h-9 pl-0 pr-1 py-1 whitespace-normal">
                {row.label}
              </TableHead>
              <TableCell className="px-1 py-1">
                {control(row.newKey, row.label + " new cards per day")}
              </TableCell>
              <TableCell className="px-1 py-1">
                {control(row.reviewKey, row.label + " reviews per day")}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p id="limit-inheritance">
        Blank overrides inherit the limit above. Today’s limits reset next study day.
      </p>
      <LimitLoadAdvice draft={draft} />
    </>
  );
}
