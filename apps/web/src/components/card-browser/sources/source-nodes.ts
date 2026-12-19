import type { DeckRow, SavedSearch, SidebarTerm, SidebarType } from "@orbit/contracts";
import { flagName } from "../card-flag";
export type Category = "saved" | "sets" | "today" | "states" | "flags" | "decks" | "types" | "tags";
export interface SourceNode {
  key: string;
  label: string;
  term?: SidebarTerm;
  children?: SourceNode[];
  flag?: number;
  deckId?: number;
  setId?: string;
}
const query = (label: string, value: string): SourceNode => ({
  key: "query:" + value,
  label,
  term: { kind: "search", value },
});
function section(key: Category, label: string, children: SourceNode[]): SourceNode {
  return { key, label, children };
}
// Library and catalog arrays are immutable snapshots. Their hierarchy
// survives a browser visit, while expansion and selection stay local.
// Weak keys release even large trees when the owning snapshot is replaced.
function bySnapshot<T>(build: (items: T[]) => SourceNode[]) {
  const trees = new WeakMap<T[], SourceNode[]>();
  return (items: T[]) => {
    const cached = trees.get(items);
    if (cached) return cached;
    const nodes = build(items);
    trees.set(items, nodes);
    return nodes;
  };
}
const deckNodes = bySnapshot((decks: DeckRow[]) => {
  const roots: SourceNode[] = [];
  const byId = new Map<number, { path: string; node: SourceNode }>();
  for (const deck of decks) {
    const parent = deck.parentId === null ? undefined : byId.get(deck.parentId);
    const path = parent ? parent.path + "::" + deck.name : deck.name;
    const node: SourceNode = {
      key: "deck:" + path,
      deckId: deck.id,
      label: deck.name,
      term: { kind: "deck", value: path },
    };
    (parent ? (parent.node.children ??= []) : roots).push(node);
    byId.set(deck.id, { path, node });
  }
  return roots;
});
const tagNodes = bySnapshot((names: string[]) => {
  const roots: SourceNode[] = [];
  const byName = new Map<string, SourceNode>();
  for (const name of names) {
    const pos = name.lastIndexOf("::");
    const parent = pos < 0 ? undefined : byName.get(name.slice(0, pos));
    const node: SourceNode = {
      key: "tag:" + name,
      label: pos < 0 ? name : name.slice(pos + 2),
      term: { kind: "tag", value: name },
    };
    (parent ? (parent.children ??= []) : roots).push(node);
    byName.set(name, node);
  }
  return roots;
});
const typeNodes = bySnapshot((types: SidebarType[]): SourceNode[] => {
  return types.map(({ name, fields, templates }) => ({
    key: "note:" + name,
    label: name,
    term: { kind: "note", value: name },
    children: [
      ...templates.map((label, ordinal): SourceNode => ({
        key: JSON.stringify(["template", name, ordinal]),
        label,
        term: { kind: "template", note: name, ordinal },
      })),
      ...fields.map((value): SourceNode => ({
        key: JSON.stringify(["field", name, value]),
        label: value,
        term: { kind: "field", note: name, value },
      })),
    ],
  }));
});
export function sourceNodes(
  decks: DeckRow[],
  saved: SavedSearch[],
  flagLabels: Record<string, string>,
  tags: string[],
  types: SidebarType[],
  sets?: { id: string; name: string }[],
) {
  const studySet = (id: string, label: string): SourceNode => ({
    label,
    key: "set:" + id,
    setId: id,
  });
  return [
    section(
      "saved",
      "Saved searches",
      saved.map(({ name, query }): SourceNode => ({
        key: "saved:" + name,
        label: name,
        term: { kind: "search", value: query },
      })),
    ),
    ...(sets?.length
      ? [
          section(
            "sets",
            "Study sets",
            sets.map((s) => studySet(s.id, s.name)),
          ),
        ]
      : []),
    section("today", "Today", [
      query("Due today", "prop:due=0"),
      query("Added today", "added:1"),
      ...(sets ? [studySet("recent", "Unsuspended today")] : []),
      query("Edited today", "edited:1"),
      query("Studied today", "rated:1"),
      query("First studied today", "introduced:1"),
      query("Rescheduled today", "resched:1"),
      query("Again today", "rated:1:1"),
      query("Overdue", "is:due -prop:due=0"),
    ]),
    section(
      "states",
      "Card state",
      [
        ["New", "new"],
        ["Learning", "learn"],
        ["Review", "review"],
        ["Suspended", "suspended"],
        ["Buried", "buried"],
      ].map(([label, state]) => query(label, "is:" + state)),
    ),
    section("flags", "Flags", [
      query("Any flag", "-flag:0"),
      ...Array.from({ length: 8 }, (_, flag) => ({
        ...query(flag ? flagName(flag, flagLabels) : "No flag", "flag:" + flag),
        flag,
      })),
    ]),
    section("decks", "Decks", [
      query("All decks", "deck:_*"),
      query("Current deck", "deck:current"),
      ...deckNodes(decks),
    ]),
    section("types", "Note types", [query("All note types", "note:_*"), ...typeNodes(types)]),
    section("tags", "Tags", [
      query("Tagged", "tag:_*"),
      query("Untagged", "-tag:_*"),
      ...tagNodes(tags),
    ]),
  ];
}
export interface SourceRow {
  node: SourceNode;
  depth: number;
  parent?: string;
  expanded: boolean;
  category: Category;
}
export function visibleSources(nodes: SourceNode[], expanded: Set<string>, filter: string) {
  const rows: SourceRow[] = [];
  const term = filter.trim().toLocaleLowerCase();
  function visit(
    node: SourceNode,
    depth: number,
    category: Category,
    parent?: string,
    showAll = false,
  ) {
    const start = rows.length;
    const name =
      node.term?.kind === "deck" || node.term?.kind === "tag" ? node.term.value : node.label;
    const match = showAll || (!!term && name.toLocaleLowerCase().includes(term));
    const open = !!node.children?.length && (!!term || expanded.has(node.key));
    rows.push({ node, depth, parent, category, expanded: open });
    if (open)
      for (const child of node.children!) visit(child, depth + 1, category, node.key, match);
    if (term && !match && rows.length === start + 1) rows.pop();
  }
  for (const node of nodes) visit(node, 0, node.key as Category);
  return rows;
}
