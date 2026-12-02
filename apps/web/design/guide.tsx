import { createRoot } from "react-dom/client";
import { Orbit } from "lucide-react";
import { Candidates, ControlSpecimen, RatingSpecimen } from "./specimens";
import { Foundations, Roles, TypeScale } from "./scales";
import { ProductReferences } from "./product-references";
import { ControlStates } from "./control-states";
import { MetricSpecimen } from "./metric-specimen";
import { Dimensions } from "./dimensions";
import "./guide.css";

const sections = [
  [
    "direction",
    "Brand direction",
    "Three samples use the same white label at toolbar size. Orbit uses Action sky for primary buttons and saves the brighter sky for non-text accents.",
    Candidates,
  ],
  [
    "foundations",
    "Foundations",
    "The white canvas, cool neutrals, and sky scale set the range for the workspace.",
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
    "Inter uses regular for reading, medium for controls and totals, and 550 for headings. Compact labels use a 12/18 line box. Table text uses 13/19 inside a 32 px row.",
    TypeScale,
  ],
  [
    "metrics",
    "Metric hierarchy",
    "Untitled UI’s label-over-value arrangement at Orbit’s desktop scale. Select either measure to compare its active state. This example uses seven days of sample reviews.",
    MetricSpecimen,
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
    "Kumo’s distinction between primary and quiet actions, rendered with Orbit’s shared shadcn components. Tab through the controls to inspect keyboard focus.",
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
    "Four equally weighted pills pair labels and intervals with distinct colors. The reviewer and session summary share the same rating palette.",
    RatingSpecimen,
  ],
  [
    "references",
    "Product references",
    "Published product screenshots informed these decisions in Orbit.",
    ProductReferences,
  ],
] as const;
function Guide() {
  return (
    <div className="guide">
      <aside>
        <a className="wordmark" href="#direction">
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
          <h1>Orbit brand guide</h1>
          <p>Untitled UI typography and Kumo controls for a compact study workspace.</p>
        </header>
        {sections.map(([id, title, description, Content]) => (
          <section key={id} id={id}>
            <h2>{title}</h2>
            <p>{description}</p>
            <Content />
          </section>
        ))}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Guide />);
