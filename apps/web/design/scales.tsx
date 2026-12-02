import foundations from "../../../packages/ui/src/foundations.css?raw";
import typography from "../../../packages/ui/src/typography.css?raw";
import studyFace from "../../../packages/anki-renderer/frame/study-face.css?raw";
import theme from "../../../packages/ui/src/theme.css?raw";
import ratings from "../../../packages/ui/src/study-ratings.css?raw";
import phases from "../src/components/workspace/accents.css?raw";
import { Fragment } from "react";

const declarations = new Map(
  Array.from(
    (foundations + theme + typography + ratings + studyFace).matchAll(/(--[\w-]+):\s*([^;]+);/g),
    (m) => [m[1], m[2]],
  ),
);
export function token(name: string): string {
  const value = declarations.get(name);
  if (!value) throw Error("Missing design token " + name);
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
function Swatches({ items }: { items: Sample[] }) {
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
      {["Neutral", "Sky"].map((family) => (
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
          .filter((name) => name.startsWith("--orbit-") && !/^--orbit-(neutral|sky)-/.test(name))
          .map((name) => ({ name, label: name.slice(8) }))}
      />
    </>
  );
}
const roles = [
  [
    "Actions and selection",
    ["Primary", "--color-primary"],
    ["Hover", "--color-primary-hover"],
    ["Pressed ink", "--color-accent-foreground"],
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
    ["page", "Card browser", "Screen or dialog"],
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
              {promptSize} / {promptLeading} · 550
            </code>
          </dt>
          <dd
            style={{
              fontFamily: token("--study-font"),
              fontSize: promptSize,
              lineHeight: promptLeading,
              fontWeight: 550,
              letterSpacing: "-0.023em",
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
