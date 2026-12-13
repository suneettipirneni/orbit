import { Tags } from "lucide-react";
import { Badge } from "@orbit/ui/components/ui/badge";
import type { CardFields } from "@orbit/contracts";

export function FieldValues({ fields, title }: { fields: CardFields["fields"]; title?: string }) {
  const front = fields[0];
  const repeated =
    fields.length > 1 && front.name === "Front" && front.value.trim() === title?.trim();
  return (
    <>
      <dl className="note-fields">
        {(repeated ? fields.slice(1) : fields).map((field) => (
          <div key={field.name} data-answer={repeated && field.name === "Back" ? "" : undefined}>
            <dt>{repeated && field.name === "Back" ? "Answer" : field.name}</dt>
            <dd dir="auto">{field.value || "—"}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
export function TagList({ tags }: { tags: string[] }) {
  return (
    <ul aria-label="Tags" className="flex flex-wrap gap-1">
      {tags.map((tag) => (
        <li key={tag} className="min-w-0 max-w-full">
          <Badge variant="secondary" className="max-w-full">
            <span className="truncate" title={tag}>
              {tag}
            </span>
          </Badge>
        </li>
      ))}
    </ul>
  );
}
export function NoteTags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <section className="note-inspector-tags">
      <h3>
        <Tags aria-hidden="true" className="size-3.5" />
        Tags
      </h3>
      <TagList tags={tags} />
    </section>
  );
}
