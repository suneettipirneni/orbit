import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import {
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@orbit/ui/components/ui/dialog";
import { FieldSet } from "@orbit/ui/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbit/ui/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@orbit/ui/components/ui/toggle-group";
import { Layers2, Code2, Palette } from "lucide-react";
import { BrowserAppearanceDialog } from "./browser-appearance-dialog";
import { CardTypeManager } from "./card-type-manager";
import { LayoutImpact } from "./layout-impact";
import { Settings2 } from "lucide-react";
import { useState } from "react";
import type { LayoutNote } from "./layout-note";
import { useLayoutDraft } from "./use-layout-draft";
import type { NoteTemplate, TemplateLayout } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { SourceEditor, names } from "./source-editor";
import { PreviewPanel } from "./preview-panel";

interface LayoutFormProps {
  /** Arrangement of fields and templates. */
  layout: TemplateLayout;
  /** Isolated frame used to display the rendered card. */
  frame: string;
  /** Note associated with the current card or edit. */
  note: LayoutNote;
  /** Values in display order. */
  values: string[];
  /** Tags attached to the notes. */
  tags: string;
  /** Beginning of the selected range. */
  start: number;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: (templates: NoteTemplate[]) => void;
}

export function LayoutForm({
  layout,
  frame,
  note,
  values,
  tags,
  start,
  close,
  saved,
}: LayoutFormProps) {
  const [panel, setPanel] = useState<"order" | "appearance" | null>(null);
  const { s, patch, value, dirty, sources, change, cancel, save, removed, added } = useLayoutDraft(
    layout,
    note,
    start,
    close,
    saved,
  );
  const preview = {
    ...sources,
    index: s.index,
    ordinal: s.ordinal,
    side: s.side,
    typedAnswer: s.typed,
    noteId: note.id,
    values,
    tags,
  };
  return (
    <Tabs
      value={s.tab}
      onValueChange={(value) => {
        const tab = value as "front" | "back" | "css";
        patch({ tab, ...(tab === "css" ? {} : { side: tab === "front" ? "question" : "answer" }) });
      }}
      orientation="vertical"
      className="template-layout flex-col"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          if (!s.discard && !s.confirming && !panel) void save();
        }
      }}
    >
      <DialogHeader className="layout-heading flex-row justify-start">
        <div>
          <DialogTitle id="layout-title">Card template editor</DialogTitle>
          <DialogDescription>
            {note.deck} · {note.noteType}
          </DialogDescription>
        </div>
        <FieldSet
          className="layout-tools min-w-0 basis-full flex-row flex-wrap gap-2 min-[800px]:flex-1 min-[800px]:basis-0"
          disabled={s.busy || s.discard || s.confirming}
        >
          <div className="template-choice w-full">
            <Button
              className="ml-auto"
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setPanel("appearance")}
            >
              Browser appearance
            </Button>
            {!layout.cloze && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Manage card types"
                title="Manage card types"
                onClick={() => setPanel("order")}
              >
                <Settings2 />
                <span className="manage-types-label">Manage</span>
              </Button>
            )}
          </div>
        </FieldSet>
      </DialogHeader>
      {s.error && (
        <Alert variant="destructive">
          <AlertDescription>{s.error}</AlertDescription>
        </Alert>
      )}
      {panel === "appearance" && (
        <BrowserAppearanceDialog
          template={s.templates[s.index]}
          fields={layout.fields}
          close={() => setPanel(null)}
          apply={(browser) => {
            patch({
              templates: s.templates.map((t, i) => (i === s.index ? { ...t, browser } : t)),
            });
            setPanel(null);
          }}
        />
      )}
      {panel === "order" && (
        <CardTypeManager
          initial={{ templates: s.templates, order: s.order, index: s.index }}
          counts={layout.cardCounts}
          close={() => setPanel(null)}
          apply={(draft) => {
            patch({
              ...draft,
              typed: "",
              error: "",
              ...(draft.order[draft.index] === null ? { tab: "front", side: "question" } : {}),
            });
            setPanel(null);
          }}
        />
      )}
      {s.confirming && (
        <LayoutImpact
          layout={layout}
          removed={removed}
          added={added}
          back={() => patch({ confirming: false })}
          save={() => save(true)}
        />
      )}
      <div className="template-workspace">
        <aside className="template-navigation" aria-label="Card types">
          <div className="flex items-center justify-between gap-2 px-2 pb-3">
            <span className="text-xs font-medium text-muted-foreground">Card types</span>
            <span className="text-xs text-muted-foreground">{s.templates.length}</span>
          </div>
          <ToggleGroup
            orientation="vertical"
            className="w-full"
            aria-label="Card type"
            value={[String(s.index)]}
            onValueChange={(values) => {
              if (values.length) patch({ index: Number(values[0]), typed: "" });
            }}
            disabled={s.busy || s.discard || s.confirming}
          >
            {s.templates.map((template, index) => (
              <ToggleGroupItem key={index} value={String(index)} className="justify-start">
                <Layers2 data-icon="inline-start" />
                <span className="truncate">{template.name}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="template-source-navigation">
            <span className="text-caption font-medium text-muted-foreground">Template files</span>
            <TabsList
              aria-label="Template source"
              className="template-file-list h-auto w-full flex-col bg-transparent max-[720px]:group-data-vertical/tabs:flex-row"
            >
              {(["front", "back", "css"] as const).map((source) => (
                <TabsTrigger
                  key={source}
                  value={source}
                  className="h-9 w-full flex-none justify-start px-2 after:hidden data-active:bg-selected data-active:text-primary max-[720px]:w-auto max-[720px]:flex-1"
                >
                  {source === "css" ? <Palette /> : <Code2 />}
                  {names[source]}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </aside>
        <FieldSet
          className="layout-panels grid gap-0"
          disabled={s.busy || s.discard || s.confirming}
        >
          <TabsContent className="flex min-h-0 min-w-0 flex-col" value={s.tab}>
            <SourceEditor
              disabled={s.busy || s.discard || s.confirming}
              key={s.index + s.tab}
              tab={s.tab}
              value={value}
              fields={layout.fields}
              change={change}
            />
          </TabsContent>
          <PreviewPanel
            key={s.index + "-" + s.ordinal}
            changeOrdinal={(ordinal) => patch({ ordinal, typed: "" })}
            frame={frame}
            input={preview}
            changeSide={(side, typed) => patch({ side, typed: typed ?? s.typed })}
          />
        </FieldSet>
      </div>
      <DialogFooter className="m-0 flex-col items-stretch sm:flex-row sm:items-center">
        <span className="text-muted-foreground">
          {s.discard
            ? "Discard unsaved template changes?"
            : `This note type is used by ${layout.notes.toLocaleString()} ${layout.notes === 1 ? "note" : "notes"}.`}
        </span>
        <div className="actions">
          <Button
            type="button"
            variant="outline"
            data-layout-cancel
            disabled={s.busy}
            onClick={
              s.confirming
                ? () => patch({ confirming: false })
                : s.discard
                  ? () => patch({ discard: false })
                  : cancel
            }
          >
            {s.confirming ? "Back" : s.discard ? "Keep editing" : "Cancel"}
          </Button>
          {s.discard ? (
            <Button type="button" onClick={close}>
              Discard changes
            </Button>
          ) : (
            <Button
              type="button"
              data-layout-save
              disabled={!dirty || s.busy || s.confirming || !!panel}
              action={() => save()}
            >
              {s.busy ? "Saving…" : "Save templates"}
            </Button>
          )}
        </div>
      </DialogFooter>
    </Tabs>
  );
}
