import { useState } from "react";
import { Columns3 } from "lucide-react";
import { ActionMenu, ActionCheckbox } from "@orbit/ui/action-menu";
import type { FilteredPreview } from "@orbit/contracts";
import { date } from "../card-info/format";

type Row = FilteredPreview["rows"][number];
const columns = [
  { name: "Front", width: 36, read: (r: Row) => r.question },
  { name: "Back", width: 29, read: (r: Row) => r.answer },
  {
    name: "Due",
    width: 13,
    read: (r: Row) =>
      r.dueDate !== null ? date(r.dueDate) : r.duePosition !== null ? "New #" + r.duePosition : "",
  },
  { name: "Interval", width: 8, read: (r: Row) => (r.interval > 0 ? r.interval + " d" : "") },
  { name: "Tags", width: 14, read: (r: Row) => r.tags.join(", ") },
  { name: "Home deck", width: 17, read: (r: Row) => r.deck },
];
export function usePreviewColumns() {
  const [visible, setVisible] = useState(columns.slice(0, 5).map((c) => c.name));
  return {
    columns: columns.filter((c) => visible.includes(c.name)),
    menu: (
      <ActionMenu label="Columns" icon={<Columns3 />}>
        {columns.slice(1).map((c) => (
          <ActionCheckbox
            key={c.name}
            checked={visible.includes(c.name)}
            onChange={(checked) =>
              setVisible(checked ? [...visible, c.name] : visible.filter((n) => n !== c.name))
            }
          >
            {c.name}
          </ActionCheckbox>
        ))}
      </ActionMenu>
    ),
  };
}
