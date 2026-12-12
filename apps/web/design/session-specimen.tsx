import { DeckCover } from "@orbit/ui/components/deck-cover";
import { itemColor } from "../src/lib/item-color";
import { PaneHeader } from "@orbit/ui/components/pane-header";
import { KeyHint } from "@orbit/ui/components/key-hint";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { useState } from "react";
import { SessionCard } from "@orbit/ui/components/session-card";
import { Button } from "@orbit/ui/button";

const decks = [
  { name: "Geology", count: 3 },
  { name: "Natural history", count: 2 },
];

export function SessionSpecimen() {
  const [index, setIndex] = useState(0);
  const deck = decks[index];
  const [due, setDue] = useState(false);
  return (
    <div className="overflow-hidden rounded-xl border bg-surface">
      <div className="@container p-3 sm:p-6">
        <SessionCard
          name={deck?.name}
          tone={deck && itemColor(deck.name)}
          count={deck?.count ?? 0}
          onStudy={() => setIndex(index + 1)}
        />
      </div>
      <div className="min-w-0">
        <PaneHeader title="Study queue" detail={decks.length - index + " ready"}>
          <ViewSwitch
            label="Sample decks"
            value={due}
            onChange={setDue}
            options={[
              { value: false, label: "All" },
              { value: true, label: "Ready" },
            ]}
          />
        </PaneHeader>
        <ol aria-live="polite">
          {decks.map(({ name, count }, i) =>
            due && i < index ? null : (
              <li
                key={name}
                className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2"
              >
                <span className="flex items-center gap-3">
                  <DeckCover tone={itemColor(name)} />
                  {name}
                </span>
                <span className="text-caption text-muted-foreground">
                  {i < index ? "Reviewed" : count + " new"}
                </span>
              </li>
            ),
          )}
        </ol>
        {due && !deck && (
          <p className="px-4 py-3 text-muted-foreground">No decks left to review.</p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5">
        <KeyHint keys={["⌘", "K"]}>Commands in Orbit</KeyHint>
        <Button variant="ghost" size="sm" onClick={() => setIndex(0)} disabled={!index}>
          Reset sample
        </Button>
      </div>
    </div>
  );
}
