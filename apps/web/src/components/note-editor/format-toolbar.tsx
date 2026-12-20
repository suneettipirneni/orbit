import { Toggle } from "@orbit/ui/components/ui/toggle";
import { useActiveFormats } from "./use-active-formats";
import { ClozeTools } from "./cloze/cloze-tools";
import { ButtonGroup } from "@orbit/ui/components/ui/button-group";
import { SuggestionPanel } from "./cloze/suggestion-panel";
import { selectedPassage, type Passage } from "./cloze/selection";
import { Button } from "@orbit/ui/button";
import { Field, FieldLabel } from "@orbit/ui/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@orbit/ui/components/ui/input-group";
import { useRef, useState } from "react";
import { Sparkles, Bold, Italic, Underline, List, ListOrdered, Link, Sigma } from "lucide-react";
import { validLink, type Format } from "./field-format";
import { AttachmentTools } from "./attachment-tools";

const groups = [
  [
    { command: "bold", label: "Bold", Icon: Bold },
    { command: "italic", label: "Italic", Icon: Italic },
    { command: "underline", label: "Underline", Icon: Underline },
  ],
  [
    { command: "insertUnorderedList", label: "Bulleted list", Icon: List },
    { command: "insertOrderedList", label: "Numbered list", Icon: ListOrdered },
  ],
  [
    { command: "link", label: "Insert link", Icon: Link },
    { command: "math", label: "Inline math", Icon: Sigma },
  ],
] as const;
interface FormatToolbarProps {
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
  /** Whether to offer cloze suggestions. */
  suggest: boolean;
  /** Returns the next available position. */
  nextOrdinal: () => number;
  /** Current selection in the format toolbar. */
  active: HTMLElement | null;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Formats the supplied value for display. */
  format: (command: Format) => void;
  /** Reports an error to the surrounding view. */
  report: (message: string) => void;
  /** Reports whether an operation is in progress. */
  busy: (value: boolean) => void;
}

export function FormatToolbar({
  cloze,
  suggest,
  nextOrdinal,
  active,
  disabled,
  format,
  report,
  busy,
}: FormatToolbarProps) {
  const isActiveFormat = useActiveFormats(active);
  const selection = useRef<{ field: HTMLElement; range: Range } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [passage, setPassage] = useState<Passage>();
  if (passage && (passage.field !== active || !suggest || disabled)) setPassage(undefined);
  function remember() {
    const s = window.getSelection();
    if (!active || !s?.rangeCount || !active.contains(s.anchorNode)) return false;
    selection.current = { field: active, range: s.getRangeAt(0).cloneRange() };
    return true;
  }
  function insert(html: string) {
    const saved = selection.current;
    if (!saved?.field.isConnected) return;
    saved.field.focus();
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(saved.range);
    document.execCommand("insertHTML", false, html);
  }
  function insertLink() {
    if (!url || !validLink(url)) {
      report("Enter a full https, http or mailto address.");
      return;
    }
    const a = document.createElement("a");
    a.href = url;
    a.textContent = selection.current?.range.toString() || url;
    insert(a.outerHTML);
    setUrl(null);
    report("");
  }
  return (
    <div className="format-strip">
      <div className="note-toolbar" role="group" aria-label="Field formatting">
        {groups.map((group, i) => (
          <ButtonGroup
            key={i}
            className="tool-group"
            aria-label={["Text style", "Lists", "Insert"][i]}
          >
            {group.map(({ command, label, Icon }) =>
              command !== "link" && command !== "math" ? (
                <Toggle
                  key={command}
                  type="button"
                  size="sm"
                  className="size-7 p-0"
                  aria-label={label}
                  title={label}
                  pressed={isActiveFormat(command)}
                  disabled={disabled || !active}
                  onMouseDown={(event) => event.preventDefault()}
                  onPressedChange={() => format(command)}
                >
                  <Icon />
                </Toggle>
              ) : (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  key={command}
                  type="button"
                  aria-label={label}
                  title={label}
                  disabled={disabled || !active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (command === "link") {
                      if (remember()) setUrl("");
                    } else format(command);
                  }}
                >
                  <Icon />
                </Button>
              ),
            )}
          </ButtonGroup>
        ))}
        {cloze && (
          <ClozeTools disabled={disabled || !active} next={nextOrdinal()} format={format} />
        )}
        {cloze && window.orbitCloze && (
          <Button
            type="button"
            variant="ghost"
            aria-label="Suggest cloze"
            title="Suggest cloze with Apple Intelligence"
            disabled={disabled || !suggest}
            aria-expanded={!!passage && passage.field === active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!active) return;
              try {
                setPassage(selectedPassage(active));
                report("");
              } catch (e) {
                report((e as Error).message);
              }
            }}
          >
            <Sparkles />
          </Button>
        )}
        <AttachmentTools
          disabled={disabled || !active}
          remember={remember}
          insert={insert}
          busy={busy}
          report={report}
        />
      </div>
      {passage && (
        <SuggestionPanel
          key={passage.start + "/" + passage.text}
          passage={passage}
          ordinal={nextOrdinal()}
          close={() => setPassage(undefined)}
        />
      )}
      {url !== null && (
        <Field orientation="horizontal" className="link-entry gap-2 px-3 pb-1.5">
          <FieldLabel htmlFor="note-link-url" className="flex-none!">
            Link
          </FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="note-link-url"
              autoFocus
              value={url}
              placeholder="https://…"
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  insertLink();
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setUrl(null);
                  selection.current?.field.focus();
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton onClick={insertLink}>Insert link</InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          <Button variant="ghost" size="xs" type="button" onClick={() => setUrl(null)}>
            Cancel
          </Button>
        </Field>
      )}
    </div>
  );
}
