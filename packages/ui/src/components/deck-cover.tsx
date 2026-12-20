import {
  Atom,
  Bone,
  BookOpen,
  Brain,
  ChartColumn,
  CodeXml,
  Cog,
  Cpu,
  createLucideIcon,
  Dna,
  Droplet,
  Earth,
  Eye,
  FlaskConical,
  HeartPulse,
  Landmark,
  Languages,
  Leaf,
  Microscope,
  Mountain,
  Music,
  Palette,
  Pill,
  ShieldPlus,
  Sigma,
  Stethoscope,
  Syringe,
  Telescope,
} from "lucide-react";
import type { DeckArt } from "@orbit/contracts";
import { cn } from "cn";
import { DeckLandscape } from "./deck-landscape";

import { defaultDeckArt } from "@orbit/contracts";
export { defaultDeckArt };

const Lungs = createLucideIcon("Lungs", [
  ["path", { d: "M12 2v8l-5 5m5-5 5 5", key: "airway" }],
  [
    "path",
    {
      d: "M9 8c0-2-1.7-2.4-3-.7C3.5 10.5 2 15 2 19q0 3 3 2l2-.7q2-.7 2-3V8Zm6 0c0-2 1.7-2.4 3-.7C20.5 10.5 22 15 22 19q0 3-3 2l-2-.7q-2-.7-2-3V8Z",
      key: "lobes",
    },
  ],
]);
const Tooth = createLucideIcon("Tooth", [
  [
    "path",
    {
      d: "M12 4C7 1 3 3 3 8c0 2.5 1.8 4 2.2 7C6.4 24 9 23 10 17q.5-3 2-3t2 3c1 6 3.6 7 4.8-2 .4-3 2.2-4.5 2.2-7 0-5-4-7-9-4l2 1",
      key: "tooth",
    },
  ],
]);

const symbols = {
  book: BookOpen,
  language: Languages,
  math: Sigma,
  code: CodeXml,
  globe: Earth,
  geology: Mountain,
  biology: Leaf,
  anatomy: HeartPulse,
  medicine: Stethoscope,
  neurology: Brain,
  orthopedics: Bone,
  ophthalmology: Eye,
  pharmacology: Pill,
  hematology: Droplet,
  immunology: ShieldPlus,
  pathology: Microscope,
  vaccination: Syringe,
  pulmonology: Lungs,
  dentistry: Tooth,
  genetics: Dna,
  astronomy: Telescope,
  statistics: ChartColumn,
  electronics: Cpu,
  engineering: Cog,
  physics: Atom,
  chemistry: FlaskConical,
  history: Landmark,
  art: Palette,
  music: Music,
};

interface CoverSymbolProps extends Pick<DeckArt, "symbol"> {}

export function CoverSymbol({ symbol }: CoverSymbolProps) {
  if (symbol === "none") return null;
  const Icon = symbols[symbol];
  return <Icon className="size-[var(--symbol-size,48%)]" aria-hidden="true" strokeWidth={1.8} />;
}

export function Contours() {
  return (
    <g fill="none" stroke="currentColor" strokeWidth=".55" opacity=".5">
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          transform={`translate(0 ${i * 5})`}
          d="M-8 -12C9 15 27 7 36-6S56-11 67-16 89-32 100-44M-6 105Q10 100 26 98C55 95 51 80 72 78S91 66 98 56"
        />
      ))}
    </g>
  );
}

// Draw each plate around (45, 0). Scale uniformly so the same artwork works
// as a central illustration or as a smaller ornament below the title.
const motifs = {
  pulse: (
    <>
      <path
        opacity=".36"
        strokeWidth=".7"
        strokeDasharray="1 3"
        d="M10-10H80M10 10H80M22-18V18M34-18V18M46-22V22M58-18V18M70-18V18"
      />
      <path
        stroke="var(--horizon)"
        opacity=".55"
        strokeWidth="1"
        d="M10 4H18C22 4 22-1 26-1S29 4 33 4H36L40 10 45-12 50 17 54 4H59C64 4 63-3 68-3S72 4 77 4H80"
      />
      <path d="M12 0H20C23 0 23-4 26-4S29 0 32 0H35L38 5 43-18 48 14 52 0H57C61 0 62-7 67-7S72 0 76 0H78" />
      <circle cx="10" r="2" />
      <circle cx="80" r="2" />
    </>
  ),
  helix: (
    <g transform="rotate(-29 45 0)">
      <path
        opacity=".62"
        strokeWidth="1.15"
        d="M11-10V10M15-9V9M19-6V6M23-2V2M29-3V3M33-7V7M37-9.4V9.4M41-10V10M45-9V9M49-6V6M53-2V2M59-3V3M63-7V7M67-9.4V9.4M71-10V10M75-9V9M79-6V6"
      />
      <path
        stroke="var(--horizon)"
        d="M10-10C24-10 26 10 40 10S56-10 70-10Q76-10 81-5M10 10C24 10 26-10 40-10S56 10 70 10Q76 10 81 5"
      />
      <path d="M10 10C24 10 26-10 40-10S56 10 70 10Q76 10 81 5" />
    </g>
  ),
  bonds: (
    <>
      <path d="M25 1 31-9.4H43L49 1 43 11.4H31ZM49 1l12-7v-10m0 10 10 6v10m0-10 8-4.6M25 1 16-4.2 10-.8M31 11.4l-4 7" />
      <path strokeWidth="1.1" d="M33-6h8m3.8 7-4 7m-7.6 0-4-7M64-8v-7" />
      <g fill="currentColor" stroke="none">
        <circle cx="16" cy="-4.2" r="2.7" />
        <circle cx="61" cy="-6" r="2.8" />
        <circle cx="71" r="3.4" />
        <circle cx="71" cy="12" r="2.4" />
      </g>
      <g stroke="var(--horizon)">
        <circle cx="61" cy="-18" r="2.6" />
        <circle cx="37" cy="1" r="3.3" strokeWidth=".9" />
      </g>
    </>
  ),
  circuit: (
    <>
      <path d="M10-11h13l11 11h9l14-14h11M10-4h10l11 11h15l14-14h20M10 3h7l11 11h10M36-17l9 9M53 14 67 0h9M65 14l7-7h8" />
      <g stroke="var(--horizon)">
        <circle cx="71" cy="-14" r="3" />
        <circle cx="41" cy="14" r="3" />
        <circle cx="34" cy="-19" r="2.4" />
        <circle cx="79" r="2.5" />
      </g>
      <path
        strokeWidth="1"
        opacity=".62"
        d="M10 10h4l9 9M19-18h6l10 10M52 5h5m-2.5-2.5v5M47 17h4m-2-2v4"
      />
    </>
  ),
  orbits: (
    <g transform="rotate(-24 45 0)">
      <ellipse cx="45" rx="36" ry="14" strokeWidth="1.1" />
      <ellipse cx="45" rx="25" ry="9" stroke="var(--horizon)" strokeWidth="1" />
      <circle cx="45" r="8" fill="currentColor" stroke="none" />
      <path
        d="M39 4Q48 7 51-4A7 7 0 0 1 39 4"
        fill="var(--shadow-ridge)"
        stroke="none"
        opacity=".4"
      />
      <circle cx="26" cy="-7" r="2.5" fill="currentColor" stroke="none" />
      <circle cx="71" cy="9.7" r="3.4" fill="currentColor" stroke="none" />
      <circle cx="14" cy="7" r="1.5" fill="currentColor" stroke="none" />
    </g>
  ),
};

// Cropped construction drawings at the edges leave a clear field for the type.
const details = {
  pulse: (
    <path d="M-2 12H72M0 18H62M0 24H43M0 30H30M0 36H20M0 42H14M12 0V52M18 0V38M24 0V32M30 0V26M36 0V24M42 0V24M48 0V18M54 0V18M60 0V18M66 0V12" />
  ),
  helix: (
    <path d="M-4 46C18 46 5 7 30 7S54 20 74-6M-4 52C18 28 0 14 12-4M0 35C27 35 15 15 39 12Q55 12 63-5M0 29C30 27 23 10 26-6M0 41C16 39 17 24 14 15S17 2 21-2" />
  ),
  bonds: (
    <path d="M-1 9 9 3 19 9V21L9 27-1 21ZM19 9 29 3 39 9V21L29 27 19 21M39 9 49 3 59 9M9 27v12L-1 45M9 39l10 6M29 3v-6M49 3v-6M9 3v-6" />
  ),
  circuit: (
    <path d="M0 43 17 26V16l8-8h32l8-8M0 51l21-21V19l7-7h17M0 33l13-13V9l7-7h21M0 28l8-8V0M28 24v-7h9M48 17h13l7-7" />
  ),
  orbits: (
    <path d="M-5 70A82 82 0 0 1 75-5M-5 60A66 66 0 0 1 64-5M-5 41A55 55 0 0 1 58-5M0 31 49 0M0 46 36 0" />
  ),
};

interface PaperArtProps extends Pick<DeckArt, "scene"> {
  /** Render artwork using the printed style. */
  printed: boolean;
  /** Use the larger presentation. */
  large: boolean;
}

export function PaperArt({ scene, printed, large }: PaperArtProps) {
  if (scene === "contours") return <Contours />;
  if (!(scene in motifs)) return null;
  const subject = scene as keyof typeof motifs;
  return (
    <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      {large && (
        <g strokeWidth=".55" opacity=".17">
          {details[subject]}
          <g transform="rotate(180 45 55)">{details[subject]}</g>
        </g>
      )}
      {large && !printed && (
        <g transform="translate(45 55)" strokeWidth=".6">
          <circle r="35" opacity=".22" />
          <circle r="32" strokeDasharray=".35 3" opacity=".5" />
          <path d="M-4-35H4M0-39v8M-4 35H4M0 31v8" opacity=".65" />
        </g>
      )}
      <g
        transform={printed ? "translate(21.6 84) scale(.52)" : "translate(0 55)"}
        strokeWidth={printed ? 1.9 : large ? 1.65 : 3}
      >
        {motifs[subject]}
      </g>
    </g>
  );
}

interface DeckCoverProps extends Partial<DeckArt> {
  /** Deck name used to resolve its path and artwork. */
  name?: string;
  /** Use the larger presentation. */
  large?: boolean;
  /** Use the compact artwork variant. */
  mini?: boolean;
  /** Additional CSS classes applied to the rendered element. */
  className?: string;
}

/** Small covers prioritize the subject. Show the printed title at reading size. */
export function DeckCover({
  tone = "teal",
  scene: selectedScene,
  symbol = "none",
  lettering = "hidden",
  name,
  large = false,
  mini = false,
  className,
}: DeckCoverProps) {
  const scene = selectedScene ?? defaultDeckArt(tone).scene;
  const paper = scene in motifs || ["plain", "grid", "ruled", "dots", "contours"].includes(scene);
  const title = large && lettering !== "hidden" ? name : undefined;
  const printed = symbol !== "none" || !!title;
  // Rows reuse a decoded landscape instead of mounting the same paths per cell.
  const compact = mini && !large && !printed && scene === defaultDeckArt(tone).scene;
  return (
    <span
      aria-hidden="true"
      className={cn("deck-cover", className)}
      data-cover={tone}
      data-scene={scene}
      data-symbol={symbol}
      data-lettering={lettering}
      data-paper={paper || undefined}
      data-motif={scene in motifs || undefined}
      data-printed={printed || undefined}
      data-mini={mini || undefined}
      data-compact={compact || undefined}
      data-large={large || undefined}
    >
      <span className="cover-front">
        {!compact && (
          <svg
            className="size-full"
            viewBox="0 0 90 110"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
          >
            {paper ? (
              <>
                {(large || !printed) && <PaperArt scene={scene} printed={printed} large={large} />}
                {large && (
                  <rect
                    x="5"
                    y="5"
                    width="80"
                    height="100"
                    rx="4"
                    stroke="currentColor"
                    strokeWidth=".6"
                    opacity=".5"
                  />
                )}
              </>
            ) : (
              <DeckLandscape scene={scene} large={large} printed={printed} />
            )}
          </svg>
        )}
        {printed && (
          <span className="cover-imprint">
            <CoverSymbol symbol={symbol} />
            {title && (
              <span className="cover-title" data-long={title.length > 11 || undefined} dir="auto">
                {title}
              </span>
            )}
          </span>
        )}
      </span>
    </span>
  );
}
