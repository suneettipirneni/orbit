import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Resolve } from "../../../lib/async-content";
import { Suspense } from "react";
import type { MouseEvent } from "react";
import type { useSourceTree } from "./use-source-tree";
import { SidebarGroup, SidebarGroupLabel } from "@orbit/ui/components/ui/sidebar";
import { SourceTree } from "./source-tree";
import type { MoveSource } from "./use-source-drag";
import { visibleSources, type SourceNode } from "./source-nodes";
export function SourcePanel({
  tree,
  source,
  nodes,
  choose,
  selected,
  error,
  commands,
  manage,
  move,
}: {
  tree: ReturnType<typeof useSourceTree>;
  source: Promise<unknown>;
  nodes: SourceNode[];
  choose: (node: SourceNode, event: MouseEvent) => void;
  selected?: string;
  error?: string;
  commands?: string;
  manage?: (node: SourceNode, trigger: HTMLElement) => void;
  move?: MoveSource;
}) {
  const [state, dispatch] = tree;
  const rows = visibleSources(nodes, state.expanded, "");
  return (
    <SidebarGroup
      className="mt-2 border-t border-line pt-2"
      aria-label="Browse collection"
      data-workspace-events={commands}
    >
      <SidebarGroupLabel>Browse collection</SidebarGroupLabel>
      <SourceTree
        move={move}
        manage={manage}
        rows={rows}
        selected={selected}
        choose={choose}
        toggle={(toggle) => dispatch({ toggle })}
        filtering={false}
      />
      <Suspense fallback={<SkeletonRows aria-label="Loading sources" rows={5} />}>
        <Resolve source={source}>
          {() =>
            !error &&
            rows.length === 0 && (
              <p role="status" className="px-2 text-control text-muted-foreground">
                No matching sources.
              </p>
            )
          }
        </Resolve>
      </Suspense>
      {error && (
        <p role="alert" className="px-2 text-control text-destructive">
          {error}
        </p>
      )}
    </SidebarGroup>
  );
}
