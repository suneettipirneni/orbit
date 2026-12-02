import type { CoreCollection } from "@orbit/anki-core";
import type { SidebarSearch, SidebarTerm, SidebarType } from "@orbit/contracts";
import { tagPaths } from "./tag-catalog.ts";

function searchNode(term: SidebarTerm) {
  if (term.kind === "search") return { parsableText: term.value };
  if (term.kind === "template" || term.kind === "field") {
    const child = term.kind === "template" ? { template: term.ordinal } : { fieldName: term.value };
    return { group: { nodes: [{ note: term.note }, child] } };
  }
  return { [term.kind]: term.value };
}

export function sidebarSearch(
  core: CoreCollection,
  { current, term, join, negate }: SidebarSearch,
) {
  const node = searchNode(term);
  const additionalNode = negate ? { negated: node } : node;
  const existingNode = { parsableText: current };
  if (join === "replace")
    return core.invoke<{ val: string }>("ReplaceSearchNode", {
      existingNode,
      replacementNode: additionalNode,
    }).val;
  if (join !== "only")
    return core.invoke<{ val: string }>("JoinSearchNodes", {
      existingNode,
      additionalNode,
      joiner: join.toUpperCase(),
    }).val;
  return core.invoke<{ val: string }>("BuildSearchString", additionalNode).val;
}

export function sidebarCatalog(core: CoreCollection) {
  const types = new Map<number, SidebarType>();
  for (const [id, name] of core.query(
    "SELECT id,name FROM notetypes ORDER BY name COLLATE unicase",
  )) {
    types.set(Number(id), { name: String(name), templates: [], fields: [] });
  }
  for (const table of ["templates", "fields"] as const) {
    for (const [id, name] of core.query("SELECT ntid,name FROM " + table + " ORDER BY ntid,ord"))
      types.get(Number(id))?.[table].push(String(name));
  }
  return { tags: tagPaths(core), types: [...types.values()] };
}
