import { Badge } from "@orbit/ui/components/ui/badge";
interface TagCellProps {
  /** Tags included in this tag cell. */
  tags: string[];
}

export function TagCell({ tags }: TagCellProps) {
  if (!tags.length) return <span className="text-muted-foreground">—</span>;
  const subjectTags = tags.filter((name) => name.toLowerCase() !== "marked");
  const tag = subjectTags[0] ?? tags[0];
  return (
    <span className="grid-tags">
      <span className="min-w-0 truncate rounded-md bg-muted/65 px-1.5 py-0.5 text-caption text-subtle">
        {tag}
      </span>
      {subjectTags.length > 1 && <Badge variant="outline">+{subjectTags.length - 1}</Badge>}
    </span>
  );
}
