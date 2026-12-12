import { useState, type CSSProperties } from "react";
import { Search, Check } from "lucide-react";
import { Button, buttonVariants } from "@orbit/ui/components/ui/button";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from "@orbit/ui/components/ui/dialog";
import { ReadingCard } from "@orbit/ui/components/reading-card";
import { ratingName } from "@orbit/ui/components/rating-mark";
import { StudyGrades, type Rating } from "../src/components/study-review/study-grades";
import { contrast, token } from "./scales";

const candidates = [
  ["Focus", "--brand-accent", "Focus outlines and chart marks"],
  ["Action", "--brand-action", "Primary action"],
  ["Hover", "--brand-hover", "Pointer over primary action"],
];
export function Candidates() {
  return (
    <div className="candidate-grid">
      {candidates.map(([label, name, role]) => {
        const value = token(name);
        const ink = token(
          name === "--brand-accent" ? "--color-primary-foreground" : "--color-action-foreground",
        );
        return (
          <article key={name} className="candidate">
            <div className="candidate-color" style={{ background: value }} />
            <div className="candidate-copy">
              <h3>{label}</h3>
              <code>{value.toUpperCase()}</code>
              <p>{role}</p>
              <div className="candidate-test">
                <span
                  className={buttonVariants()}
                  style={{ backgroundColor: value, color: ink } as CSSProperties}
                >
                  Study deck
                </span>
                <strong>
                  {contrast(value, ink).toFixed(2)}:1
                  {contrast(value, ink) < 4.5 && " · Below AA"}
                </strong>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
const cards = ["Stellar parallax", "The Hertzsprung–Russell diagram", "Orbital periods"];
export function ControlSpecimen() {
  const [query, search] = useState(""),
    [selected, select] = useState<string[]>([cards[0]]);
  return (
    <div className="control-specimen">
      <div className="flex items-center gap-2">
        <InputGroup className="max-w-64">
          <InputGroupInput
            type="search"
            aria-label="Search example cards"
            placeholder="Search cards…"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
        </InputGroup>
        <Dialog>
          <DialogTrigger render={<Button className="ml-auto" />}>Card info</DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Selected cards</DialogTitle>
              <DialogDescription>
                {selected.length} of {cards.length} cards selected.
              </DialogDescription>
            </DialogHeader>
            <ul>
              {selected.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <DialogFooter>
              <DialogClose render={<Button variant="secondary" />}>Done</DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div className="specimen-rows">
        {cards
          .filter((n) => n.toLowerCase().includes(query.toLowerCase()))
          .map((card) => (
            <label key={card} data-selected={selected.includes(card) || undefined}>
              <Checkbox
                checked={selected.includes(card)}
                onCheckedChange={(checked) =>
                  select(checked ? [...selected, card] : selected.filter((n) => n !== card))
                }
              />
              {card}
            </label>
          ))}
      </div>
      <span role="status">{selected.length} selected</span>
    </div>
  );
}
export function RatingSpecimen() {
  const [rating, rate] = useState<Rating>();
  const [revealed, reveal] = useState(false);
  return (
    <div className="rating-specimen">
      <ReadingCard title={<h3 className="text-title">Which star is nearest the Sun?</h3>}>
        {revealed && (
          <p className="mt-3 border-t border-line pt-3 text-reading">Proxima Centauri</p>
        )}
      </ReadingCard>
      <StudyGrades
        answer={revealed}
        disabled={false}
        intervals={["1m", "6m", "10m", "3d"]}
        reveal={() => {
          reveal(true);
          rate(undefined);
        }}
        rate={(value) => {
          rate(value);
          reveal(false);
        }}
      />
      <p role="status">
        {rating ? (
          <>
            <Check size={13} />
            {ratingName(rating)} selected
          </>
        ) : revealed ? (
          "Select a rating to try the control."
        ) : (
          "Reveal the answer to see the intervals."
        )}
      </p>
    </div>
  );
}
