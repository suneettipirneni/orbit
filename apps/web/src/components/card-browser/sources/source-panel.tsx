import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Resolve } from "../../../lib/async-content";
import { Suspense } from "react";
import type { MouseEvent } from "react";
import type { useSourceTree } from "./use-source-tree";
import { SidebarGroup, SidebarGroupLabel } from "@orbit/ui/components/ui/sidebar";
import { SourceTree } from "./source-tree";
import type { MoveSource } from "./use-source-drag";
import { visibleSources, type SourceNode } from "./source-nodes";
interface SourcePanelProps {
  /** Hierarchy shown in the sidebar. */
  tree: ReturnType<typeof useSourceTree>;
  /** Read started by the owner for this view. */
  source: Promise<unknown>;
  /** Children available at this level. */
  nodes: SourceNode[];
  /** Reports the chosen item to the owner. */
  choose: (node: SourceNode, event: MouseEvent) => void;
  /** Current selection in the source panel. */
  selected?: string;
  /** Failure to report for the current operation. */
  error?: string;
  /** Commands exposed to keyboard and menu navigation. */
  commands?: string;
  /** Opens management actions for the selected source. */
  manage?: (node: SourceNode, trigger: HTMLElement) => void;
  /** Moves a source within the tree. */
  move?: MoveSource;
}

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
}: SourcePanelProps) {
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
