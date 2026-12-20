import { useState } from "react";
import { removeSearchTerm, searchTerms } from "../search-query";
import type { CardScope } from "@orbit/contracts";
import { buildQuery, group, rule, scopeRule, type Group, type Rule } from "./expression";

export interface Filters {
  /** Original value before applying changes. */
  base: string;
  /** Hierarchy shown in the sidebar. */
  tree: Group;
}

function append(tree: Group, item: Rule): Group {
  if (tree.join === "all" || tree.items.length < 2)
    return { ...tree, join: "all", items: [...tree.items, item] };
  return group([tree, item]);
}

function filledConditions(tree: Group): Group {
  const items: Group["items"] = [];
  for (const item of tree.items) {
    if (item.type === "rule") {
      if (item.value.trim()) items.push(item);
    } else {
      const child = filledConditions(item);
      if (child.items.length) items.push(child);
    }
  }
  return { ...tree, items };
}

export function useBrowserFilters(
  query: string,
  scope: CardScope,
  apply: (query: string, scope: CardScope) => void,
  initialField: Rule["field"] = "state",
) {
  const [saved, setSaved] = useState<Filters>();
  const current = saved && buildQuery(saved.base, saved.tree) === query ? saved : undefined;
  function withRule(item: Rule): Filters {
    return current
      ? { ...current, tree: append(current.tree, item) }
      : { base: query, tree: group([item]) };
  }

  function update(next: Filters, nextScope: CardScope) {
    const tree = filledConditions(next.tree);
    setSaved(tree.items.length ? { ...next, tree } : undefined);
    apply(buildQuery(next.base, tree), nextScope);
  }

  return {
    current,
    draftForBuilder() {
      if (scope !== "all") return withRule(scopeRule(scope));
      return current ?? { base: query, tree: group([rule(initialField)]) };
    },
    submit: (next: Filters) => update(next, "all"),
    add: (item: Rule) => update(withRule(item), scope),
    remove(index: number) {
      if (!current) return;
      const baseTerms = searchTerms(current.base).filter((term) => term.key);
      if (index < baseTerms.length) {
        update({ ...current, base: removeSearchTerm(current.base, baseTerms[index]) }, scope);
        return;
      }
      // The builder emits one term per leaf, in depth-first order. Keep the
      // remaining groups editable, including when two rules look identical.
      let position = baseTerms.length;
      function withoutRule(tree: Group): Group {
        return {
          ...tree,
          items: tree.items.map((item) =>
            item.type === "group"
              ? withoutRule(item)
              : position++ === index
                ? { ...item, value: "" }
                : item,
          ),
        };
      }
      update({ ...current, tree: withoutRule(current.tree) }, scope);
    },
  };
}

export type BrowserFilters = ReturnType<typeof useBrowserFilters>;
