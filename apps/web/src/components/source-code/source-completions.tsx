import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { Card } from "@orbit/ui/components/ui/card";
import { Command, CommandItem, CommandList } from "@orbit/ui/components/ui/command";
import { acceptCompletion, completionKey } from "./editing";
import type { SourceKind } from "./document";

type Menu = NonNullable<ReturnType<typeof completionKey.getState>>;

interface SourceCompletionsProps {
  /** Editor instance or state for the active field. */
  editor: Editor;
  /** Actions available for this item. */
  menu: Menu;
  /** Discriminator used to interpret this source completions. */
  kind: SourceKind;
}

export function SourceCompletions({ editor, menu, kind }: SourceCompletionsProps) {
  const caret = editor.view.coordsAtPos(editor.state.selection.from);
  const options = menu.match.options;
  const dialog = editor.view.dom.closest<HTMLElement>('[data-slot="dialog-content"]');
  const origin = dialog?.getBoundingClientRect();
  const bounds = origin ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const width = Math.min(224, bounds.width - 16);
  const left = Math.max(bounds.left + 8, Math.min(caret.left, bounds.right - width - 8));
  const spaceAbove = caret.top - bounds.top;
  const spaceBelow = bounds.bottom - caret.bottom;
  const above = spaceBelow < options.length * 32 + 12 && spaceAbove > spaceBelow;
  const maxHeight = Math.max(0, Math.min(288, (above ? spaceAbove : spaceBelow) - 14));
  return createPortal(
    <Card
      className="z-50 p-0"
      style={{
        position: dialog ? "absolute" : "fixed",
        left: left - (origin?.left ?? 0),
        ...(above
          ? { bottom: (origin?.bottom ?? window.innerHeight) - caret.top + 3 }
          : { top: caret.bottom - (origin?.top ?? 0) + 3 }),
        width,
      }}
    >
      <Command
        label="Code completions"
        shouldFilter={false}
        value={options[menu.index].label}
        onValueChange={(label) => {
          const index = options.findIndex((item) => item.label === label);
          if (index >= 0 && index !== menu.index)
            editor.view.dispatch(editor.state.tr.setMeta(completionKey, index));
        }}
      >
        <CommandList label="Code completions" style={{ maxHeight }}>
          {options.map((item, index) => (
            <CommandItem
              key={item.label}
              value={item.label}
              onMouseDown={(event) => event.preventDefault()}
              onSelect={() => acceptCompletion(editor, index, kind)}
            >
              {item.label}
            </CommandItem>
          ))}
        </CommandList>
      </Command>
    </Card>,
    dialog ?? document.body,
  );
}
