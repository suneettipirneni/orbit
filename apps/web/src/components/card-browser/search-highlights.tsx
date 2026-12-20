import { useScroll } from "@orbit/ui/hooks/use-scroll";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { tokenTone, type SearchTerm } from "./search-query";

type ValueRange = AbstractRange & { getBoundingClientRect(): DOMRect; disconnect(): void };
type RangeInput = HTMLInputElement & {
  createValueRange(start: number, end: number): ValueRange;
};
const nativeRanges = "createValueRange" in HTMLInputElement.prototype && "highlights" in CSS;

export function suggestionAnchor(input: HTMLInputElement, offset: number) {
  if (!nativeRanges) {
    const marker = input.parentElement?.querySelector(`[data-offset="${offset}"]`);
    return (marker ?? input).getBoundingClientRect().left;
  }
  const range = (input as RangeInput).createValueRange(offset, offset);
  const left = range.getBoundingClientRect().left;
  range.disconnect();
  return left;
}

interface Props {
  /** Input supplied to this operation. */
  input: RefObject<HTMLInputElement | null>;
  /** Search expression used to select matching records. */
  query: string;
  /** Leading portion of the search expression. */
  prefix: number;
  /** Parsed conditions in the search expression. */
  terms: SearchTerm[];
}

// Paint on the native search control so selection, copying and IME still operate
// on the exact string sent to Anki.
function useSearchHighlights({ input, query, terms, prefix }: Props) {
  const mirror = useRef<HTMLDivElement>(null);
  // Keep one native input for the complete query, including copy/select-all and
  // desktop shortcuts. Only the suffix following the chips needs to paint here.
  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    const measure = mirror.current?.firstElementChild;
    if (prefix && prefix <= query.length && nativeRanges) {
      const range = (field as RangeInput).createValueRange(0, prefix);
      field.style.setProperty("text-indent", -range.getBoundingClientRect().width + "px");
      range.disconnect();
    } else {
      field.style.setProperty(
        "text-indent",
        prefix && measure ? -measure.getBoundingClientRect().width + "px" : "",
      );
    }
    if (!nativeRanges) return;
    const ranges: ValueRange[] = [];
    const colors = new Map<string, Highlight>();
    function paint(tone: string, start: number, end: number) {
      if (start >= end) return;
      const name = "orbit-search-" + tone;
      const highlight = colors.get(name) ?? new Highlight();
      const range = (field as RangeInput).createValueRange(start, end);
      ranges.push(range);
      highlight.add(range);
      colors.set(name, highlight);
    }
    for (const { key, start, end, valueStart } of terms) {
      if (!key || start < prefix) continue;
      paint("key", start, valueStart);
      paint(tokenTone(key), valueStart, end);
    }
    for (const [name, highlight] of colors) CSS.highlights.set(name, highlight);
    return () => {
      for (const name of colors.keys()) CSS.highlights.delete(name);
      for (const range of ranges) range.disconnect();
    };
  }, [input, terms, prefix, query]);
  useScroll(input, (field) => {
    // Even a read of scrollLeft forces layout of a newly visible grid.
    // An empty field has no text or chips to align.
    if (!query) return;
    // Chromium can scroll into a negative text-indent when the query shortens.
    if (field.scrollLeft < 0) field.scrollTo({ left: 0 });
    if (mirror.current) mirror.current.scrollLeft = field.scrollLeft;
  });

  return mirror;
}

export function SearchHighlights({ input, query, terms, prefix }: Props) {
  const mirror = useSearchHighlights({ input, query, terms, prefix });
  if (nativeRanges) return null;
  // Older webviews can still show the value backgrounds under the real text.
  return (
    <div ref={mirror} aria-hidden="true" className="search-highlights">
      <span className="absolute invisible">{query.slice(0, prefix)}</span>
      {terms.map(
        ({ key, start, valueStart, end }, index) =>
          start >= prefix && (
            <span key={start}>
              {query.slice(Math.max(prefix, terms[index - 1]?.end ?? 0), start)}
              {key && query.slice(start, valueStart)}
              <span
                data-offset={key ? valueStart : start}
                data-search-tone={key ? tokenTone(key) : undefined}
              >
                {query.slice(key ? valueStart : start, end)}
              </span>
            </span>
          ),
      )}
      {query.slice(Math.max(prefix, terms.at(-1)?.end ?? 0))}
    </div>
  );
}
