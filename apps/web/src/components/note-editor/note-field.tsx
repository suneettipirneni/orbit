import { Skeleton } from "@orbit/ui/components/ui/skeleton";
import { lazy, Suspense, useReducer, type ReactNode } from "react";
import { Collapsible, CollapsibleContent } from "@orbit/ui/components/ui/collapsible";
import { InputGroup } from "@orbit/ui/components/ui/input-group";
import { Field, FieldDescription } from "@orbit/ui/components/ui/field";
import { fieldColor } from "../../lib/item-color";
import { prepareSounds } from "./sound-tags";
import { FieldRecovery } from "./field-recovery";
import { AttachmentPlayer } from "./attachment-player";
import { FieldHeading } from "./field-heading";
import type { EditableNote } from "@orbit/contracts";
import { fieldHTML, prepareImage } from "./field-images";
import { editableFragment } from "./field-format";

const SourceCode = lazy(() => import("../source-code/source-code"));

interface FieldState {
  /** Original field state input before local changes. */
  source: boolean;
  /** Text to present to the user. */
  message: string;
  /** Preview of the proposed result. */
  preview?: string;
  /** Whether the contents are folded away. */
  collapsed: boolean;
}
interface Props {
  /** Content rendered inside this component. */
  children?: ReactNode;
  /** Toggles whether the item stays pinned. */
  pin?: () => Promise<void>;
  /** Whether the pin control is unavailable. */
  pinDisabled: boolean;
  /** Field to display or modify. */
  field: EditableNote["fields"][number];
  /** Field content with markup preserved. */
  html: string;
  /** Zero-based position in the containing list. */
  index: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Reports whether recovery is in progress. */
  recovering?: (busy: boolean) => void;
  /** Whether the nested content is visible. */
  expanded: boolean;
  /** Whether to hide this element. */
  hidden: boolean;
  /** Handles the expand event. */
  onExpand: () => void;
  /** Marks the element being edited. */
  activate: (element: HTMLElement | null) => void;
  /** Reports the edited value to the owner. */
  change: (value: string) => void;
}
export function NoteField({
  children,
  pin,
  pinDisabled,
  field,
  html,
  index,
  disabled,
  recovering,
  expanded,
  hidden,
  onExpand,
  activate,
  change,
}: Props) {
  const [{ source, message, preview, collapsed }, patch] = useReducer(
    (s: FieldState, p: Partial<typeof s>) => ({ ...s, ...p }),
    field,
    (initial): FieldState => ({
      source: !!initial.plainText || !editableFragment(initial.html),
      message: "",
      collapsed: !!initial.collapsed,
    }),
  );
  // Rich fields own their DOM while typing. Recreate only this field
  // when an explicit version choice supplies new HTML from outside it.
  const [generation, refresh] = useReducer((n: number) => n + 1, 0);
  const setPreview = (preview?: string) => patch({ preview });
  const fieldId = "note-field-" + index;
  function switchMode() {
    if (source && !editableFragment(html)) {
      patch({ message: "This field contains custom HTML. Edit it in source mode." });
      return;
    }
    setPreview(undefined);
    activate(null);
    patch({ source: !source, message: "", collapsed: false });
  }
  return (
    <Collapsible
      open={!collapsed || expanded}
      onOpenChange={(open) => {
        if (expanded) onExpand();
        activate(null);
        patch({ collapsed: !open });
      }}
      render={<Field />}
      className="note-field gap-0"
      aria-labelledby={fieldId + "-label"}
      data-tone={fieldColor(field.name)}
      data-sticky={field.sticky}
      hidden={hidden}
      data-expanded={expanded}
    >
      <FieldHeading
        fieldId={fieldId}
        name={field.name}
        source={source}
        expanded={expanded}
        collapsed={collapsed}
        disabled={disabled}
        sticky={!!field.sticky}
        pin={pin}
        pinDisabled={pinDisabled}
        toggleSource={switchMode}
        toggleExpanded={() => {
          onExpand();
          document.getElementById(fieldId)?.focus();
        }}
      />
      <CollapsibleContent keepMounted className="note-field-content">
        {field.description && (
          <FieldDescription id={fieldId + "-description"} className="field-description">
            {field.description}
          </FieldDescription>
        )}
        {source ? (
          <Suspense
            fallback={
              <Skeleton role="status" aria-label="Opening source" className="h-36 w-full" />
            }
          >
            <SourceCode
              id={fieldId}
              kind="field"
              label={field.name}
              dir={field.rtl ? "rtl" : "ltr"}
              value={html}
              change={change}
              disabled={disabled}
              onFocus={() => activate(null)}
            />
          </Suspense>
        ) : (
          <InputGroup
            variant="embedded"
            className="h-auto items-stretch has-[[data-slot=input-group-control]:focus-visible]:ring-0"
          >
            <div
              key={generation}
              data-slot="input-group-control"
              aria-disabled={disabled || undefined}
              id={fieldId}
              className="note-rich"
              aria-placeholder={
                field.name === "Front" ? "Question" : field.name === "Back" ? "Answer" : undefined
              }
              dir={field.rtl ? "rtl" : "auto"}
              role="textbox"
              aria-multiline="true"
              aria-labelledby={fieldId + "-label"}
              aria-describedby={field.description ? fieldId + "-description" : undefined}
              ref={(element) => {
                if (!element || element.dataset.ready) return;
                const content = editableFragment(html);
                if (content) {
                  prepareSounds(content);
                  for (const img of content.querySelectorAll("img")) prepareImage(img);
                  element.replaceChildren(content);
                }
                element.dataset.ready = "true";
              }}
              contentEditable={!disabled}
              suppressContentEditableWarning
              onFocus={(event) => activate(event.currentTarget)}
              onInput={(e) => change(fieldHTML(e.currentTarget))}
              onPaste={(e) => {
                e.preventDefault();
                document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
              }}
              onClick={(e) => {
                if ((e.target as Element).closest("a")) e.preventDefault();
                const chip = (e.target as Element).closest<HTMLElement>("[data-sound]");
                if (chip?.dataset.sound) setPreview(chip.dataset.sound);
              }}
              onKeyDown={(e) => {
                const chip = (e.target as HTMLElement).closest<HTMLElement>("[data-sound]");
                if (chip?.dataset.sound && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  e.stopPropagation();
                  setPreview(chip.dataset.sound);
                }
              }}
              onDrop={(e) => e.preventDefault()}
            />
          </InputGroup>
        )}
        {recovering && !hidden && /<(?:img|audio|video|source|object)\b|\[sound:/i.test(html) && (
          <FieldRecovery
            html={html}
            disabled={disabled}
            busy={recovering}
            change={(value) => {
              activate(null);
              setPreview(undefined);
              change(value);
              refresh();
            }}
          />
        )}
        {preview && !hidden && (!collapsed || expanded) && (
          <AttachmentPlayer
            key={preview}
            name={preview}
            close={() => {
              setPreview(undefined);
              document.getElementById(fieldId)?.focus();
            }}
          />
        )}
      </CollapsibleContent>
      {children}
      {message && <small role="status">{message}</small>}
    </Collapsible>
  );
}
