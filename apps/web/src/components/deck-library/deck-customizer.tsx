import { type ReactNode, useState } from "react";
import { useButtonAction } from "@orbit/react-hooks";
import { Ban, Check, Pencil, RotateCcw, Shuffle } from "lucide-react";
import { coverScenes, coverSymbols, coverTitles, coverTones, type DeckArt } from "@orbit/contracts";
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

const groups = [
  { field: "scene", label: "Design", choices: coverScenes },
  { field: "tone", label: "Color", choices: coverTones },
  { field: "symbol", label: "Symbol", choices: coverSymbols },
  { field: "lettering", label: "Title", choices: coverTitles },
] as const;

const colors: Record<DeckArt["tone"], string> = {
  teal: "Blue",
  iris: "Violet",
  berry: "Orchid",
  rose: "Rose",
  amber: "Coral",
  lagoon: "Slate",
  indigo: "Mint",
  lime: "Lime",
  gold: "Gold",
  midnight: "Midnight",
};

function pick<T>(options: readonly T[]) {
  return options[Math.floor(Math.random() * options.length)];
}

function shuffled(art: DeckArt): DeckArt {
  return {
    tone: pick(coverTones.filter((tone) => tone !== art.tone)),
    scene: pick(coverScenes),
    symbol: art.symbol,
    lettering: pick(coverTitles),
  };
}

export function CoverButton({
  path,
  large = false,
  customize,
}: {
  path: string;
  large?: boolean;
  customize: (trigger: HTMLElement) => void;
}) {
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
        name={path.split("::").at(-1)}
        large={large}
        className={large ? undefined : "w-8"}
      />
      <span
        className={
          "absolute z-10 grid place-items-center rounded-full border border-line bg-raised shadow-control " +
          (large
            ? "right-0 bottom-1 size-6 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
            : "-right-1 -bottom-1 size-4")
        }
      >
        <Pencil aria-hidden="true" className={large ? "size-3" : "size-2.5"} />
      </span>
    </Button>
  );
}

interface Props {
  deckId: number;
  path: string;
  refresh: () => void;
  close: () => void;
  trigger: HTMLElement;
}

export function DeckCustomizer({ deckId, path, refresh, close, trigger }: Props) {
  const { saved, inherited } = useDeckArt(path);
  const [draft, setDraft] = useState(saved);
  const { pending: busy, run } = useButtonAction();
  const [error, setError] = useState("");
  const art = draft ?? inherited;
  const changed = groups.some(({ field }) => draft?.[field] !== saved?.[field]);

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

export function CoverPicker({
  path,
  art,
  canReset,
  onChange,
  busy,
  children,
}: {
  path: string;
  art: DeckArt;
  canReset: boolean;
  onChange: (art: DeckArt | undefined) => void;
  busy: boolean;
  children?: ReactNode;
}) {
  const deckName = path.split("::").at(-1)?.trim() || "New deck";
  const reset = path.includes("::") ? "Use parent cover" : "Restore default cover";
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
        {groups.map(({ field, label, choices }) => (
          <TabsContent className="cover-choices" key={field} value={field}>
            <FieldSet
              data-field={field}
              className="cover-options grid gap-x-1 gap-y-3 data-[field=scene]:gap-y-1.5 data-[field=symbol]:gap-y-1"
              disabled={busy}
            >
              <FieldLegend className="sr-only">{label}</FieldLegend>
              {choices.map((choice) => {
                const name =
                  field === "tone"
                    ? colors[choice as DeckArt["tone"]]
                    : choice[0].toUpperCase() + choice.slice(1);
                const option = { ...art, [field]: choice };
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
                      checked={art[field] === choice}
                      onChange={() => onChange(option)}
                    />
                    <CoverOption
                      field={field}
                      option={option}
                      selected={art[field] === choice}
                      name={name}
                      deckName={deckName}
                    />
                  </FieldLabel>
                );
              })}
            </FieldSet>
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}

function CoverOption({
  field,
  option,
  selected,
  name,
  deckName,
}: {
  field: keyof DeckArt;
  option: DeckArt;
  selected: boolean;
  name: string;
  deckName?: string;
}) {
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
