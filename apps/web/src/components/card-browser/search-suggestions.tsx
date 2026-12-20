import { Fragment, useLayoutEffect, useRef, type RefObject } from "react";
import {
  CalendarDays,
  History,
  ArrowLeft,
  ArrowRight,
  PencilLine,
  GitBranch,
  CircleDot,
  Files,
  Flag,
  Hash,
  Layers2,
  ListFilter,
  Tag,
  type LucideIcon,
} from "lucide-react";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { filters, tokenTone, type Suggestion } from "./search-query";
import { changeFields } from "./filters/expression";
import { CardFlag } from "./card-flag";
import { suggestionAnchor } from "./search-highlights";

const icons: Record<string, LucideIcon> = {
  change: History,
  steps: Hash,
  property: PencilLine,
  source: GitBranch,
  before: ArrowLeft,
  after: ArrowRight,
  deck: Layers2,
  tag: Tag,
  is: CircleDot,
  flag: Flag,
  note: Files,
  card: Layers2,
  prop: Hash,
  rated: CalendarDays,
  added: CalendarDays,
  introduced: CalendarDays,
  edited: CalendarDays,
  resched: CalendarDays,
};

export function FilterIcon({ field }: { field: string }) {
  const Icon = Object.hasOwn(icons, field) ? icons[field] : ListFilter;
  return (
    <Icon
      aria-hidden="true"
      className="size-3.5 shrink-0"
      data-search-tone={field ? tokenTone(field) : undefined}
    />
  );
}

function category(key: string) {
  if (Object.hasOwn(changeFields, key)) return "Changes";
  if (["deck", "tag", "is", "note", "card", "flag", "preset"].includes(key)) return "Collection";
  if (["added", "rated", "edited", "introduced", "prop", "resched"].includes(key))
    return "Study history";
  if (["cid", "nid", "did", "mid"].includes(key)) return "Identifiers";
  return "Text & data";
}

interface Props {
  id: string;
  items: Suggestion[];
  active: number;
  choose: (item: Suggestion) => void;
  status?: string;
  field: string;
  offset: number;
  input: RefObject<HTMLInputElement | null>;
  anchor?: HTMLButtonElement;
}

export function SearchSuggestions({
  id,
  items,
  active,
  choose,
  status,
  field,
  offset,
  input,
  anchor,
}: Props) {
  const list = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = popup.current;
    const control = input.current;
    const form = control?.form;
    if (!control || !menu || !form) return;
    const place = () => {
      const left = form.getBoundingClientRect().left;
      const start = anchor?.getBoundingClientRect().left ?? suggestionAnchor(control, offset);
      const available = document.documentElement.clientWidth - left - menu.offsetWidth - 8;
      menu.style.left = Math.max(0, Math.min(available, start - left)) + "px";
    };
    const resize = new ResizeObserver(place);
    resize.observe(form);
    resize.observe(control);
    control.addEventListener("scroll", place);
    place();
    return () => {
      resize.disconnect();
      control.removeEventListener("scroll", place);
    };
  }, [input, offset, anchor]);
  useLayoutEffect(() => {
    if (active < 0 || !items[active]) list.current?.scrollTo(0, 0);
    else document.getElementById(id + "-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, items, id]);

  const title = Object.hasOwn(filters, field)
    ? filters[field]
    : Object.hasOwn(changeFields, field)
      ? changeFields[field as keyof typeof changeFields]
      : "Filters";
  const grouped = !field && items.length > 6;
  return (
    <div ref={popup} className="search-suggestions" onMouseDown={(event) => event.preventDefault()}>
      {!grouped && (
        <div className="mb-1 flex h-7 items-center gap-2 border-b border-line px-2 pb-1 text-caption font-medium text-muted-foreground">
          <FilterIcon field={field} />
          {title}
        </div>
      )}
      {status && (
        <div role="status" className="p-2 text-muted-foreground">
          {status}
        </div>
      )}
      <div ref={list} role="listbox" id={id} aria-label={title + " suggestions"}>
        {items.map((item, index) => (
          <Fragment key={item.text}>
            {grouped && (!index || category(items[index - 1].key) !== category(item.key)) && (
              <div
                role="presentation"
                className="px-2 pt-2 pb-1 text-caption font-medium text-muted-foreground not-first:mt-1 not-first:border-t not-first:border-line"
              >
                {category(item.key)}
              </div>
            )}
            <div
              role="option"
              aria-label={item.label}
              id={id + "-" + index}
              aria-selected={active === index}
              data-suggested={index === Math.max(0, active)}
              title={item.label}
              onClick={() => choose(item)}
            >
              {!field && <FilterIcon field={item.key} />}
              {field === "flag" && <CardFlag index={Number(item.label)} />}
              <span className="truncate">{item.label}</span>
              {!item.complete && (
                <span className="ml-auto text-caption text-muted-foreground">{item.text}</span>
              )}
              {index === Math.max(0, active) && (
                <Kbd className={item.complete ? "ml-auto" : undefined} aria-hidden="true">
                  Tab
                </Kbd>
              )}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}
