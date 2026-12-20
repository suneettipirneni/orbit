import { changeLabel, type CardChange, type TimeRow } from "@orbit/contracts";
import { diffWordsWithSpace } from "diff";
import {
  ArrowRight,
  FolderPlus,
  FolderMinus,
  CalendarDays,
  Flag,
  Folder,
  History,
  Pause,
  Play,
  Plus,
  Minus,
  Tag,
  Trash2,
  Undo2,
  PencilLine,
  BookOpen,
  Layers,
  Archive,
  FolderPen,
} from "lucide-react";
import { CardFlag, flagIndex } from "../card-browser/card-flag";

const icons: Record<string, typeof Flag> = {
  Flag,
  Tags: Tag,
  Schedule: CalendarDays,
  Reviews: BookOpen,
  Added: Plus,
  Deleted: Trash2,
  Unsuspended: Play,
  Suspended: Pause,
  Deck: Folder,
  Decks: Folder,
  "Study sets": Folder,
  Unburied: Undo2,
  Fields: PencilLine,
  "Note type": Layers,
  Buried: Archive,
};
export function describe(row: CardChange) {
  const field = changeLabel(row);
  const added = row.before === "∅",
    removed = row.after === "∅";
  if (row.field === "Set name")
    return added ? "Created set" : removed ? "Deleted set" : "Renamed set";
  if (field === "Study sets") return added ? "Added to set" : "Removed from set";
  if (field === "Fields") return row.field.slice(8);
  if (field === "Decks") return added ? "Created deck" : removed ? "Deleted deck" : "Renamed deck";
  return field;
}

interface ChangeKindProps {
  /** Current record in the table. */
  row: TimeRow;
}

export function ChangeKind({ row }: ChangeKindProps) {
  const kind = changeLabel(row);
  const Icon =
    kind === "Study sets"
      ? row.after === "∅"
        ? FolderMinus
        : row.before === "∅"
          ? FolderPlus
          : FolderPen
      : (icons[kind] ?? History);
  const name = describe(row);
  return (
    <span className="tm-kind" data-kind={kind}>
      <span className="tm-symbol" aria-hidden="true">
        <Icon fill={kind === "Unsuspended" || kind === "Suspended" ? "currentColor" : "none"} />
      </span>
      <span className="truncate" title={name}>
        {name}
      </span>
      {row.steps > 1 && (
        <span className="tm-steps" title={row.steps.toLocaleString() + " events combined"}>
          <Layers aria-hidden="true" />
          <span className="sr-only">Events combined </span>
          {row.steps.toLocaleString()}
        </span>
      )}
    </span>
  );
}

type Side = "before" | "after";
interface Props {
  /** Current record in the table. */
  row: CardChange;
}
interface ValueProps {
  /** Current record in the table. */
  row: CardChange;
  /** Which side to display. */
  side: Side;
}

export function Value({ row, side }: ValueProps) {
  const value = row[side];
  if (value === "∅" || !value)
    return <span className="text-muted-foreground">{value === "∅" ? "—" : "Empty"}</span>;
  return (
    <span className="tm-value">
      {row.field === "Flag" && <CardFlag index={flagIndex(value)} />}
      {row.field === "State" && <i className="tm-dot" data-value={value} aria-hidden="true" />}
      {row.field.startsWith("Membership · ") && (
        <Folder className="tm-set-mark" aria-hidden="true" />
      )}
      <span>{value}</span>
    </span>
  );
}

function compareText({ before, after }: CardChange) {
  // Notes have bounded excerpts. Fall back to the full recorded values when
  // two edits have too little in common to justify a costly word diff.
  return diffWordsWithSpace(before, after, { maxEditLength: 160 });
}
function textField(row: CardChange) {
  return (
    row.field.startsWith("Field · ") ||
    row.field === "Deck name" ||
    row.field === "Set name" ||
    row.field === "Schedule"
  );
}
function tagChanges(row: TimeRow) {
  const tags = (value: string) => new Set(value === "None" ? [] : value.split(" "));
  const before = tags(row.before),
    after = tags(row.after);
  return [
    ...[...before].filter((t) => !after.has(t)).map((tag) => ({ tag, added: false })),
    ...[...after].filter((t) => !before.has(t)).map((tag) => ({ tag, added: true })),
  ];
}
export function Arrow() {
  return <ArrowRight aria-hidden="true" className="tm-arrow" />;
}

export function renderChangePreview(row: TimeRow) {
  const removed = row.after === "∅",
    added = row.before === "∅";
  if (removed || added) {
    return (
      <span className="tm-values">
        {!row.id && (row.field === "Set name" || row.field === "Deck name") ? (
          <span className="text-muted-foreground">
            {row.field === "Set name" ? "Study set" : "Deck"}
          </span>
        ) : (
          <Value row={row} side={removed ? "before" : "after"} />
        )}
      </span>
    );
  }
  if (row.field === "Tags") {
    const changes = tagChanges(row);
    if (changes.length)
      return (
        <span className="tm-values">
          {changes.slice(0, 2).map(({ tag, added }) => (
            <span className="tm-tag" key={tag} data-side={added ? "after" : "before"}>
              {added ? <Plus aria-hidden="true" /> : <Minus aria-hidden="true" />}
              <span className="sr-only">{added ? "Added " : "Removed "}</span>
              <span className="truncate">{tag}</span>
            </span>
          ))}
          {changes.length > 2 && (
            <span className="text-caption text-muted-foreground">+{changes.length - 2}</span>
          )}
        </span>
      );
  }
  if (textField(row)) {
    const diff = compareText(row);
    if (diff) {
      const before = diff
        .filter((p) => p.removed)
        .map((p) => p.value)
        .join(" … ")
        .trim();
      const after = diff
        .filter((p) => p.added)
        .map((p) => p.value)
        .join(" … ")
        .trim();
      if (before || after)
        return (
          <span className="tm-values">
            {before && <del>{before}</del>}
            {before && after && <Arrow />}
            {after && <ins>{after}</ins>}
          </span>
        );
    }
  }
  return (
    <span className="tm-values">
      <Value row={row} side="before" />
      <Arrow />
      <Value row={row} side="after" />
    </span>
  );
}
export function EventValues({ row }: Props) {
  if (textField(row) && row.before !== "∅" && row.after !== "∅") {
    const diff = compareText(row);
    if (diff)
      return (
        <span className="tm-history-text">
          {diff.map((part, i) =>
            part.added ? (
              <ins key={i}>{part.value}</ins>
            ) : part.removed ? (
              <del key={i}>{part.value}</del>
            ) : (
              part.value
            ),
          )}
        </span>
      );
  }
  return (
    <span className="tm-history-values">
      <Value row={row} side="before" />
      <Arrow />
      <Value row={row} side="after" />
    </span>
  );
}
export function ChangeDetails({ row }: Props) {
  const diff =
    (textField(row) || row.field === "Tags") && row.before !== "∅" && row.after !== "∅"
      ? compareText(row)
      : undefined;
  return (
    <dl className="tm-compare">
      {(["before", "after"] as const).map((side) => (
        <div key={side}>
          <dt>{side === "before" ? "Before" : "After"}</dt>
          <dd>
            {diff && row[side] ? (
              diff.map((part, i) => {
                if (part.removed) return side === "before" ? <del key={i}>{part.value}</del> : null;
                if (part.added) return side === "after" ? <ins key={i}>{part.value}</ins> : null;
                return part.value;
              })
            ) : (
              <Value row={row} side={side} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
