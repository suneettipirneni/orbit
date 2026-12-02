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
import { StudyGrades, type Rating } from "../src/components/study-review/study-grades";
import { contrast, token } from "./scales";

const candidates = [
  ["Accent sky", "--brand-accent", "Focus outlines and chart marks"],
  ["Action sky", "--brand-action", "Primary actions with white labels"],
  ["Deep sky", "--brand-ink", "Pressed controls and text on blue"],
];
export function Candidates() {
  return (
    <div className="candidate-grid">
      {candidates.map(([label, name, role]) => {
        const value = token(name);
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
                  style={{ "--color-primary": value } as CSSProperties}
                >
                  Study deck
                </span>
                <strong>
                  {contrast(value, "#ffffff").toFixed(2)}:1
                  {contrast(value, "#ffffff") < 4.5 && " · Below AA"}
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
  const names = ["Again", "Hard", "Good", "Easy"];
  return (
    <div className="rating-specimen">
      <StudyGrades
        answer
        disabled={false}
        intervals={["1m", "6m", "10m", "3d"]}
        reveal={() => {}}
        rate={rate}
      />
      <p role="status">
        {rating ? (
          <>
            <Check size={13} />
            {names[rating - 1]} selected
          </>
        ) : (
          "Select a rating to try the control."
        )}
      </p>
    </div>
  );
}
