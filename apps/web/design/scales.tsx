import foundations from "../../../packages/ui/src/foundations.css?raw";
import typography from "../../../packages/ui/src/typography.css?raw";
import studyFace from "../../../packages/anki.js/frame/study-face.css?raw";
import theme from "../../../packages/ui/src/theme.css?raw";
import ratings from "../../../packages/ui/src/study-ratings.css?raw";
import phases from "../src/components/workspace/accents.css?raw";
import { Fragment } from "react";

// The isolated renderer defines its desktop scale before narrow-window overrides.
const studyDefaults = studyFace.split("@media")[0];
const declarations = new Map(
  Array.from(
    (foundations + theme + typography + ratings + studyDefaults).matchAll(
      /(--[\w-]+):\s*([^;]+);/g,
    ),
    (m) => [m[1], m[2]],
  ),
);
export function token(name: string): string {
  const current = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const value = current.startsWith("#") ? current : declarations.get(name);
  if (!value) throw Error("Missing design token " + name);
  // Production CSS can shorten #ffffff to #fff. Contrast uses full RGB channels.
  if (/^#[0-9a-f]{3}$/i.test(value)) return value.replace(/[0-9a-f]/gi, (digit) => digit + digit);
  const pair = /^light-dark\((#\w+),\s*(#\w+)\)$/.exec(value);
  if (pair) return document.documentElement.dataset.theme === "light" ? pair[1] : pair[2];
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  return alias ? token(alias[1]) : value;
}
export function contrast(a: string, b: string) {
  function luminance(hex: string) {
    const channels = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }
  const first = luminance(a),
    second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
type Sample = { label: string; name: string };
interface SwatchesProps {
  /** Items included in this swatches. */
  items: Sample[];
}

export function Swatches({ items }: SwatchesProps) {
  return (
    <dl className="swatches">
      {items.map(({ label, name }) => (
        <div key={label}>
          <dt>
            <i title={name + " → " + declarations.get(name)} style={{ background: token(name) }} />
            {label}
          </dt>
          <dd>
            <code>{token(name).toUpperCase()}</code>
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function Foundations() {
  return (
    <>
      {["Neutral", "Blue"].map((family) => (
        <Fragment key={family}>
          <h3>{family}</h3>
          <Swatches
            items={[...declarations.keys()]
              .filter((name) => name.startsWith("--orbit-" + family.toLowerCase() + "-"))
              .sort((a, b) => Number(a.split("-").at(-1)) - Number(b.split("-").at(-1)))
              .map((name) => ({ name, label: name.split("-").at(-1)! }))}
          />
        </Fragment>
      ))}
      <h3>Status and chart colors</h3>
      <Swatches
        items={[...declarations.keys()]
          .filter((name) => name.startsWith("--orbit-") && !/^--orbit-(neutral|blue)-/.test(name))
          .map((name) => ({ name, label: name.slice(8) }))}
      />
    </>
  );
}
const roles = [
  [
    "Actions and selection",
    ["Primary", "--color-action"],
    ["Hover", "--color-primary-hover"],
    ["Selected text", "--color-accent-foreground"],
    ["Focus", "--color-focus"],
    ["Selected row", "--color-selected"],
  ],
  [
    "Review activity",
    ["1–9 reviews", "--activity-low"],
    ["10–39 reviews", "--activity-mid"],
    ["40+ reviews", "--activity-high"],
  ],
  [
    "Surfaces and text",
    ["Canvas", "--color-surface"],
    ["Chrome", "--color-chrome"],
    ["Raised", "--color-raised"],
    ["Field", "--color-field"],
    ["Secondary", "--color-secondary"],
    ["Divider", "--color-line"],
    ["Input stroke", "--color-input"],
    ["Body", "--color-ink"],
    ["Supporting", "--color-muted-foreground"],
  ],
] as const;
export function Roles() {
  const states = [
    ...phases.matchAll(/\.grid-state\[data-state="(.*?)"\] \{\s*--state-dot: var\((--[\w-]+)\)/g),
  ].map((m) => ({ label: m[1], name: m[2] }));
  const gradeNames = ["Again", "Hard", "Good", "Easy"];
  const grades = [...ratings.matchAll(/--grade-fill: var\((--[\w-]+)\)/g)].map((m, i) => ({
    label: gradeNames[i],
    name: m[1],
  }));
  return (
    <>
      {roles.map(([group, ...items]) => (
        <Fragment key={group}>
          <h3>{group}</h3>
          <Swatches items={items.map(([label, name]) => ({ label, name }))} />
        </Fragment>
      ))}
      <h3>Scheduling states</h3>
      <Swatches items={states} />
      <h3>Review ratings</h3>
      <Swatches items={grades} />
      <h3>Rating chart marks</h3>
      <Swatches
        items={gradeNames.map((label) => ({ label, name: "--plot-" + label.toLowerCase() }))}
      />
    </>
  );
}
function typeWeight(name: string, emphasis?: string) {
  if (emphasis) return Number(token(emphasis));
  const weight = "--text-" + name + "--font-weight";
  return Number(declarations.has(weight) ? token(weight) : token("--font-weight-normal"));
}
export function TypeScale() {
  const examples = [
    ["display", "Astronomy", "Next deck"],
    ["title", "Natural history", "Screen or deck title"],
    ["page", "Edit note", "Dialog title"],
    ["object", "Stellar parallax", "Selected object"],
    ["section", "Review history", "Section heading"],
    ["metric", "18 cards", "Queue count"],
    ["stat", "48", "Report total"],
    ["reading", "The apparent shift of a nearby star.", "Card field text"],
    ["body", "What does stellar parallax measure?", "Body text"],
    ["control", "Move deck", "Control label", "--font-weight-medium"],
    ["caption", "Reviewed yesterday", "Supporting detail"],
  ];
  const promptSize = token("--study-prompt-size");
  const promptLeading = token("--study-prompt-leading");
  const proseSize = token("--study-prose-size");
  const proseLeading = token("--study-prose-leading");
  return (
    <>
      <h3>Workspace</h3>
      <dl className="type-scale">
        {examples.map(([name, text, role, emphasis]) => (
          <div key={role}>
            <dt>
              {role}
              <code>
                {token("--text-" + name)} / {token("--text-" + name + "--line-height")} ·{" "}
                {typeWeight(name, emphasis)}
              </code>
            </dt>
            <dd
              style={{
                fontSize: token("--text-" + name),
                lineHeight: token("--text-" + name + "--line-height"),
                fontWeight: typeWeight(name, emphasis),
                letterSpacing: declarations.has("--text-" + name + "--letter-spacing")
                  ? token("--text-" + name + "--letter-spacing")
                  : undefined,
              }}
            >
              {text}
            </dd>
          </div>
        ))}
      </dl>
      <h3>Stock review cards</h3>
      <dl className="type-scale">
        <div>
          <dt>
            Study prompt
            <code>
              {promptSize} / {promptLeading} · 500
            </code>
          </dt>
          <dd
            style={{
              fontFamily: token("--study-font"),
              fontSize: promptSize,
              lineHeight: promptLeading,
              fontWeight: 500,
              letterSpacing: "-0.02em",
            }}
          >
            What does stellar parallax measure?
          </dd>
        </div>
        <div>
          <dt>
            Study prose
            <code>
              {proseSize} / {proseLeading} · 400
            </code>
          </dt>
          <dd
            style={{
              fontFamily: token("--study-font"),
              fontSize: proseSize,
              lineHeight: proseLeading,
            }}
          >
            The apparent shift of a nearby star against more distant stars as Earth moves around the
            Sun.
          </dd>
        </div>
      </dl>
    </>
  );
}
