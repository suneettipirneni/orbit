import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ViewSwitch } from "@orbit/ui/components/view-switch";
import { Orbit } from "lucide-react";
import { Candidates, ControlSpecimen, RatingSpecimen } from "./specimens";
import { Foundations, Roles, TypeScale } from "./scales";
import { ProductReferences } from "./product-references";
import { ControlStates } from "./control-states";
import { MetricSpecimen } from "./metric-specimen";
import { TableSpecimen } from "./table-specimen";
import { Dimensions } from "./dimensions";
import { SessionSpecimen } from "./session-specimen";
import "./guide.css";

const sections = [
  [
    "session",
    "Next study session",
    "Start a sample session to see how the next deck and remaining queue change.",
    SessionSpecimen,
  ],
  [
    "direction",
    "Interaction colors",
    "Cobalt highlights the main action. White labels stay legible in both appearances.",
    Candidates,
  ],
  [
    "foundations",
    "Foundations",
    "Neutral surfaces separate the sidebar, work area and popovers. Blue, pink and green distinguish chart series.",
    Foundations,
  ],
  [
    "roles",
    "Color roles",
    "Shared tokens give each value a job. Scheduling states describe a card. Rating colors describe the answer you just gave.",
    Roles,
  ],
  [
    "type",
    "Typography",
    "Orbit uses Inter with native system fallbacks. Session titles use 26/32, section titles 17/24, controls 13/20 and captions 12/16. Compact rows are 32 px tall. Reading rows start at 56 px and include an answer.",
    TypeScale,
  ],
  [
    "metrics",
    "Metric hierarchy",
    "Switch between reviews and review time. Active days count dates with at least one answer. True retention uses eligible reviews.",
    MetricSpecimen,
  ],
  [
    "tables",
    "Data tables",
    "Keep labels visible as rows scroll. Align figures on the right and pair comparison bars with exact values. Sort by reviews or choose a deck to inspect the selected row.",
    TableSpecimen,
  ],
  [
    "geometry",
    "Spacing and corners",
    "Dimensions are shown at their rendered size on a 1× display.",
    Dimensions,
  ],
  [
    "states",
    "Component states",
    "Use one filled action per task. Tab through the controls to inspect keyboard focus.",
    ControlStates,
  ],
  [
    "interaction",
    "Controls and surfaces",
    "Search, select a row, and open Card info to see the input border, focus ring, selected surface, and dialog elevation.",
    ControlSpecimen,
  ],
  [
    "review",
    "Study actions",
    "Reveal the answer and choose a rating. The same symbols and colors carry through to the session summary.",
    RatingSpecimen,
  ],
  [
    "references",
    "Product references",
    "Published product screenshots informed these decisions in Orbit.",
    ProductReferences,
  ],
] as const;
export function Guide() {
  const [appearance, setAppearance] = useState<"dark" | "light">("light");
  return (
    <div className="guide">
      <aside>
        <a className="wordmark" href="#session">
          <Orbit aria-hidden="true" /> Orbit
        </a>
        <nav aria-label="Brand guide">
          {sections.map(([id, title]) => (
            <a key={id} href={"#" + id}>
              {title}
            </a>
          ))}
        </nav>
      </aside>
      <main>
        <header>
          <h1>Orbit design system</h1>
          <p>Compact controls, keyboard commands and study surfaces.</p>
          <ViewSwitch
            className="mt-3"
            label="Appearance"
            value={appearance}
            options={[
              { value: "dark", label: "Dark" },
              { value: "light", label: "Light" },
            ]}
            onChange={(mode) => {
              document.documentElement.dataset.theme = mode;
              setAppearance(mode);
            }}
          />
        </header>
        {sections.map(([id, title, description, Content]) => (
          <section key={id} id={id}>
            <h2>{title}</h2>
            <p>{description}</p>
            <Content key={["direction", "foundations", "roles"].includes(id) ? appearance : id} />
          </section>
        ))}
      </main>
    </div>
  );
}
document.documentElement.dataset.theme = "light";
createRoot(document.getElementById("root")!).render(<Guide />);
