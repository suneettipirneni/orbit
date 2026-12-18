// Use the shipping Mac renderer. Only export artwork, never device-specific
// fonts or deck names. iOS supplies the user's title at display time.
import { DeckCover, CoverSymbol } from "@orbit/ui/components/deck-cover";
import { coverScenes, coverSymbols, coverTones } from "@orbit/contracts";
import { Ban, Check, RotateCcw, Shuffle } from "lucide-react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const root = createRoot(document.body);
flushSync(() =>
  root.render(
    <>
      {coverTones.map((tone) => (
        <DeckCover key={tone} tone={tone} />
      ))}
      {coverScenes.map((scene) => (
        <section key={scene} id={scene}>
          <DeckCover scene={scene} large />
          <DeckCover scene={scene} symbol="book" large />
          <DeckCover scene={scene} />
          <DeckCover scene={scene} symbol="book" />
        </section>
      ))}
      {coverSymbols.map((symbol) => (
        <div key={symbol} data-icon={symbol}>
          {symbol === "none" ? <Ban /> : <CoverSymbol symbol={symbol} />}
        </div>
      ))}
      <div data-icon="reset">
        <RotateCcw />
      </div>
      <div data-icon="shuffle">
        <Shuffle />
      </div>
      <div data-icon="check">
        <Check />
      </div>
    </>,
  ),
);

// Resolve browser color-mix in sRGB once. Native SVG understands colors and
// local paint servers but has no CSS custom properties or OKLab mixing.
const ctx = document.createElement("canvas").getContext("2d")!;
function color(el: HTMLElement, value: string) {
  el.style.color = value;
  ctx.fillStyle = getComputedStyle(el).color;
  ctx.fillRect(0, 0, 1, 1);
  return (
    "#" +
    Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("")
  );
}
const palette = Object.fromEntries(
  coverTones.map((tone) => {
    const el = document.querySelector<HTMLElement>('[data-cover="' + tone + '"]')!;
    return [
      tone,
      {
        cover: color(el, "var(--cover)"),
        horizon: color(el, "var(--horizon)"),
        deep: color(el, "var(--deep)"),
        ridge: color(el, "var(--shadow-ridge)"),
        back: color(el, "color-mix(in srgb, var(--horizon) 27%, var(--cover))"),
      },
    ];
  }),
);
function sceneXml(svg: SVGSVGElement) {
  // Inline the landscape's local paint servers. React generates a different
  // ID per mount. Each native SVG has its own ID scope.
  const group = svg.querySelector("g[style]");
  const style = group?.getAttribute("style") ?? "";
  group?.removeAttribute("style");
  let xml = svg.innerHTML;
  for (const [, key, value] of style.matchAll(/(--[\w-]+):\s*([^;]+)/g))
    xml = xml.replaceAll("var(" + key + ")", value.trim());
  return xml
    .replaceAll(/_r_[\da-z]+_/gi, "")
    .replaceAll("var(--shadow-ridge)", "var(--ridge)")
    .replaceAll("currentColor", "#fff3d7");
}
export const art = {
  palette,
  scenes: Object.fromEntries(
    coverScenes.map((scene) => {
      const section = document.getElementById(scene)!;
      const cover = section.querySelector(".deck-cover")!;
      const [large, printed, small, smallPrinted] = Array.from(
        section.querySelectorAll<SVGSVGElement>(".cover-front > svg"),
        sceneXml,
      );
      return [
        scene,
        {
          paper: cover.hasAttribute("data-paper"),
          motif: cover.hasAttribute("data-motif"),
          large,
          printed,
          small,
          smallPrinted,
        },
      ];
    }),
  ),
  icons: Object.fromEntries(
    Array.from(document.querySelectorAll<HTMLElement>("[data-icon]"), (el) => [
      el.dataset.icon,
      el.querySelector("svg")!.innerHTML,
    ]),
  ),
};
