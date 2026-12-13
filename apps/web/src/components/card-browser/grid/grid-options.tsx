import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@orbit/ui/components/ui/dropdown-menu";
import { useState } from "react";
import { Columns3 } from "lucide-react";
import { ActionMenu, ActionCheckbox, ActionItem } from "@orbit/ui/action-menu";
import { columnGroups, columns, type ColumnKey } from "./columns";
import { useColumnLayout } from "./use-column-layout";
import { noteColumns } from "./note-columns";
import type { NoteColumnKey } from "@orbit/contracts";
const defaults = {
  visible: ["question", "due", "deck", "state", "intervalDays", "tags"] as ColumnKey[],
  pinned: true,
};
type GridOptions = typeof defaults;
type AvailableColumn = (typeof columns)[number];
function readOptions<K extends ColumnKey>(
  storageKey: string,
  available: (AvailableColumn & { key: K })[],
  fixed: K,
  defaults: GridOptions,
): GridOptions {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (Array.isArray(stored?.visible) && typeof stored.pinned === "boolean")
      return {
        visible: available
          .filter((c) => c.key === fixed || stored.visible.includes(c.key))
          .map((c) => c.key),
        pinned: stored.pinned,
      };
  } catch {
    /* The grid also works without browser storage. */
  }
  return defaults;
}
function useColumns<K extends ColumnKey>(
  storageKey: string,
  available: (AvailableColumn & { key: K })[],
  fixed: K,
  defaults: GridOptions,
  pinLabel?: string,
) {
  const [options, setOptions] = useState(() => readOptions(storageKey, available, fixed, defaults));
  const layout = useColumnLayout<ColumnKey>(
    storageKey + ".layout",
    available.map((c) => c.key),
    options.pinned && pinLabel ? fixed : undefined,
  );
  const visible = available
    .filter((c) => options.visible.includes(c.key))
    .sort((a, b) => layout.order.indexOf(a.key) - layout.order.indexOf(b.key))
    .map((c) => ({ ...c, defaultWidth: c.width, width: layout.widths[c.key] ?? c.width }));
  function update(next: typeof defaults) {
    setOptions(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Session-only preference. */
    }
  }
  const menu = (
    <ActionMenu label="Columns" icon={<Columns3 />}>
      {columnGroups
        .filter((group) => available.some((c) => c.group === group && c.key !== fixed))
        .map((group) => (
          <DropdownMenuGroup key={group}>
            <DropdownMenuLabel>{group}</DropdownMenuLabel>
            {available
              .filter((c) => c.key !== fixed && c.group === group)
              .map((c) => (
                <ActionCheckbox
                  key={c.key}
                  checked={options.visible.includes(c.key)}
                  onChange={(v) =>
                    update({
                      ...options,
                      visible: v
                        ? [...options.visible, c.key]
                        : options.visible.filter((k) => k !== c.key),
                    })
                  }
                >
                  {c.label}
                </ActionCheckbox>
              ))}
          </DropdownMenuGroup>
        ))}
      {pinLabel && (
        <>
          <DropdownMenuSeparator />
          <ActionCheckbox
            checked={options.pinned}
            onChange={(pinned) => update({ ...options, pinned })}
          >
            {pinLabel}
          </ActionCheckbox>
        </>
      )}
      {layout.customized && <ActionItem onClick={layout.reset}>Reset widths and order</ActionItem>}
    </ActionMenu>
  );
  return {
    menu,
    layout,
    columns: visible,
    pinned: options.pinned,
  };
}

const readingKey = "orbit.cardGrid.reading";

function readReading() {
  try {
    return localStorage.getItem(readingKey) === "true";
  } catch {
    return false;
  }
}
export function openingGrid() {
  const { visible } = readOptions("orbit.cardGrid.v1", columns, "question", defaults);
  return {
    answer: readReading() || visible.includes("answer"),
    retrievability: visible.includes("retrievability"),
  };
}

export function useGridOptions() {
  const grid = useColumns("orbit.cardGrid.v1", columns, "question", defaults, "Pin question");
  const [reading, setReading] = useState(readReading);
  return {
    ...grid,
    reading,
    changeReading(enabled: boolean) {
      setReading(enabled);
      try {
        localStorage.setItem(readingKey, String(enabled));
      } catch {
        // Continue with the window's preference if storage isn't available.
      }
    },
  };
}

export function useNoteGridOptions() {
  return useColumns<NoteColumnKey>("orbit.noteGrid.v1", noteColumns, "noteFld", {
    visible: ["noteFld", "noteType", "template", "tags"],
    pinned: false,
  });
}
