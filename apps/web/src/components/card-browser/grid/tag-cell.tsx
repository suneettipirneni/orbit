import { Badge } from "@orbit/ui/components/ui/badge";
export function TagCell({ tags }: { tags: string[] }) {
  if (!tags.length) return <span className="text-muted-foreground">—</span>;
  const subjectTags = tags.filter((name) => name.toLowerCase() !== "marked");
  const tag = subjectTags[0] ?? tags[0];
  return (
    <span className="grid-tags">
      <span className="min-w-0 truncate text-control">{tag}</span>
      {subjectTags.length > 1 && <Badge variant="outline">+{subjectTags.length - 1}</Badge>}
    </span>
  );
}
