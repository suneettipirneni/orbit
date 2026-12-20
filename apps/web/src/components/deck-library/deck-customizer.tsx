import { type ReactNode, useState } from "react";
import { useButtonAction } from "@orbit/react-hooks";
import { Ban, Check, Pencil, RotateCcw, Shuffle } from "lucide-react";
import {
  coverGroups as groups,
  coverEditorLabels,
  deckArtChanged,
  deckLeaf,
  coverOptions,
  coverNames as colors,
  shuffleCover as shuffled,
  type DeckArt,
} from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { FieldSet, FieldLegend, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { CoverSymbol, DeckCover } from "@orbit/ui/components/deck-cover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@orbit/ui/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@orbit/ui/components/ui/tabs";
import { request } from "../../lib/api";
import { notifyCoverChange, useDeckArt } from "./deck-mark";
import { DeckPath } from "./deck-path";

interface CoverButtonProps {
  /** Full deck path, including parent names. */
  path: string;
  /** Use the larger presentation. */
  large?: boolean;
  /** Opens the customization controls. */
  customize: (trigger: HTMLElement) => void;
}

export function CoverButton({ path, large = false, customize }: CoverButtonProps) {
  const { art } = useDeckArt(path);
  return (
    <Button
      variant="ghost"
      type="button"
      aria-label="Edit deck cover"
      title="Customize deck"
      aria-haspopup="dialog"
      className="cover-button group relative h-auto border-0 p-0 hover:bg-transparent"
      onClick={(event) => customize(event.currentTarget)}
    >
      <DeckCover
        {...art}
        name={deckLeaf(path)}
        large={large}
        className={large ? undefined : "w-8"}
      />
      <span
        className={
          "cover-pencil absolute z-10 grid place-items-center rounded-full text-ink " +
          (large ? "right-0 bottom-1 size-7" : "-right-1 -bottom-1 size-4.5")
        }
      >
        <Pencil aria-hidden="true" className={large ? "size-3" : "size-2.5"} />
      </span>
    </Button>
  );
}

interface Props {
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Full deck path, including parent names. */
  path: string;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Control used to open the surface. */
  trigger: HTMLElement;
}

export function DeckCustomizer({ deckId, path, refresh, close, trigger }: Props) {
  const { saved, inherited } = useDeckArt(path);
  const [draft, setDraft] = useState(saved);
  const { pending: busy, run } = useButtonAction();
  const [error, setError] = useState("");
  const art = draft ?? inherited;
  const changed = deckArtChanged(draft, saved);

  async function save(signal: AbortSignal) {
    setError("");
    try {
      await request("setDeckCover", { deckId, art: draft ?? null }, signal);
      refresh();
      close();
      notifyCoverChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this cover.");
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={() =>
          trigger.isConnected ? trigger : document.getElementById("deck-" + deckId)
        }
        className="cover-editor max-h-[calc(100dvh-1rem)] gap-0 overflow-y-auto rounded-2xl p-0 sm:max-w-[432px]"
      >
        <header className="grid grid-cols-[1fr_auto_1fr] items-center p-3">
          <Button variant="ghost" className="justify-self-start" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <DialogTitle>Customize deck</DialogTitle>
          <Button
            className="min-w-15 justify-self-end rounded-full"
            disabled={!changed || busy}
            onClick={() => run(save)}
          >
            {busy ? "Saving…" : "Save"}
          </Button>
        </header>
        <CoverPicker path={path} art={art} canReset={!!draft} onChange={setDraft} busy={busy}>
          <DialogDescription className="mb-4 flex min-w-0 items-center justify-center gap-2 px-6 text-center text-object text-foreground">
            <DeckCover {...art} mini />
            <DeckPath name={path} />
          </DialogDescription>
          {error && (
            <p className="px-4 pt-2 text-center text-destructive" role="alert">
              {error}
            </p>
          )}
        </CoverPicker>
      </DialogContent>
    </Dialog>
  );
}

interface CoverPickerProps {
  /** Full deck path, including parent names. */
  path: string;
  /** Cover illustration and styling for this deck. */
  art: DeckArt;
  /** Whether a default value is available to restore. */
  canReset: boolean;
  /** Reports the edited value to the owner. */
  onChange: (art: DeckArt | undefined) => void;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Content rendered inside this component. */
  children?: ReactNode;
}

export function CoverPicker({ path, art, canReset, onChange, busy, children }: CoverPickerProps) {
  const { title: deckName, reset } = coverEditorLabels(path);
  return (
    <>
      <div className="cover-stage">
        <Button
          type="button"
          size="icon-lg"
          variant="secondary"
          className="rounded-full"
          aria-label={reset}
          title={reset}
          disabled={!canReset || busy}
          onClick={() => onChange(undefined)}
        >
          <RotateCcw />
        </Button>
        <DeckCover
          key={canReset ? groups.map(({ field }) => art[field]).join("-") : "automatic"}
          {...art}
          name={deckName}
          large
        />
        <span className="sr-only" role="status">
          {colors[art.tone]} {art.scene}, {art.symbol === "none" ? "no symbol" : art.symbol},{" "}
          {art.lettering} title
        </span>
        <Button
          type="button"
          size="icon-lg"
          variant="secondary"
          className="rounded-full"
          aria-label="Shuffle cover"
          title="Shuffle cover"
          disabled={busy}
          onClick={() => onChange(shuffled(art))}
        >
          <Shuffle />
        </Button>
      </div>
      {children}
      <Tabs defaultValue="scene" className="min-w-0 gap-0">
        <TabsList
          variant="line"
          aria-label="Cover features"
          className="w-full gap-0 border-b border-line px-3"
        >
          {groups.map(({ field, label }) => (
            <TabsTrigger type="button" value={field} key={field}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        {groups.map((group) => {
          const { field, label, columns } = group;
          return (
            <TabsContent className="cover-choices" key={field} value={field}>
              <FieldSet
                data-field={field}
                style={{ gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))" }}
                className="cover-options grid gap-x-1 gap-y-3 data-[field=scene]:gap-y-1.5 data-[field=symbol]:gap-y-1"
                disabled={busy}
              >
                <FieldLegend className="sr-only">{label}</FieldLegend>
                {coverOptions(group, art).map(({ choice, option, name, selected }) => {
                  return (
                    <FieldLabel
                      key={choice}
                      className={`cover-choice w-full text-caption font-normal ${field === "scene" ? "gap-0.5" : "gap-1.5"}`}
                      title={name}
                    >
                      <Input
                        className="size-full"
                        type="radio"
                        name={field}
                        aria-label={name}
                        value={choice}
                        checked={selected}
                        onChange={() => onChange(option)}
                      />
                      <CoverOption
                        field={field}
                        option={option}
                        selected={selected}
                        name={name}
                        deckName={deckName}
                      />
                    </FieldLabel>
                  );
                })}
              </FieldSet>
            </TabsContent>
          );
        })}
      </Tabs>
    </>
  );
}

interface CoverOptionProps {
  /** Field to display or modify. */
  field: keyof DeckArt;
  /** Choice represented by this entry. */
  option: DeckArt;
  /** Whether this item belongs to the current selection. */
  selected: boolean;
  /** Name identifying this cover option. */
  name: string;
  /** Name of the deck shown to the user. */
  deckName?: string;
}

export function CoverOption({ field, option, selected, name, deckName }: CoverOptionProps) {
  switch (field) {
    case "tone":
      return (
        <>
          <span className="cover-swatch" data-cover={option.tone}>
            {selected && <Check aria-hidden="true" />}
          </span>
          {name}
        </>
      );
    case "symbol":
      return (
        <span className="cover-sample cover-symbol">
          {option.symbol === "none" ? (
            <Ban aria-hidden="true" />
          ) : (
            <CoverSymbol symbol={option.symbol} />
          )}
        </span>
      );
    case "lettering":
      return (
        <span className="cover-sample cover-type">
          <span className="cover-lettering" data-lettering={option.lettering}>
            {option.lettering === "hidden" ? (
              <Ban aria-hidden="true" className="size-5" />
            ) : (
              deckName
            )}
          </span>
          {name}
        </span>
      );
    case "scene":
      return (
        <>
          <span className="cover-sample">
            <DeckCover tone={option.tone} scene={option.scene} large />
          </span>
          {name}
        </>
      );
  }
}
