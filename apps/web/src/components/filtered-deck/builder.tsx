import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { useExitGuard } from "../workspace/use-exit-guard";
import { WorkspacePath } from "../workspace/workspace-path";
import { useReducer, useRef } from "react";
import { ListFilter, Layers2 } from "lucide-react";
import type {
  FilteredOptions,
  FilteredDraft,
  FilteredPreview,
  FilterTerm,
  SavedSearch,
} from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { FilterSettings } from "./settings";
import { SearchExpression } from "./search-expression";
import { PreviewTable } from "./preview-table";

export interface FilterSeed {
  /** Display name of the study set. */
  setTitle?: string;
  /** Search expression used to narrow the results. */
  search: string;
  /** Individual condition in the search. */
  term: 0 | 1;
}
interface Props {
  /** Initial values used to populate the filter. */
  seed?: FilterSeed;
  /** Reports whether deck construction is in progress. */
  building?: (busy: boolean) => void;
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Saved searches available in the current scope. */
  searches: SavedSearch[];
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Reports the identifier of the completed deck. */
  built: (id: number) => void;
}
interface State {
  /** Unsaved changes being edited. */
  draft: FilteredDraft;
  /** Preview of the proposed result. */
  preview?: FilteredPreview;
  /** Operation currently in progress. */
  busy?: "preview" | "build";
  /** Failure to report for the current operation. */
  error?: string;
  /** Stage that reported the error. */
  failed?: "build" | "preview";
}
type Action =
  | { type: "patch"; delta: Partial<FilteredDraft> }
  | { type: "busy"; value: "preview" | "build" }
  | { type: "preview"; result: FilteredPreview }
  | { type: "error"; message: string };
function reduce(s: State, a: Action): State {
  switch (a.type) {
    case "patch":
      return { draft: { ...s.draft, ...a.delta } };
    case "busy":
      return { ...s, busy: a.value, error: undefined };
    case "preview":
      return { ...s, busy: undefined, preview: a.result };
    case "error":
      return { ...s, busy: undefined, error: a.message, failed: s.busy };
  }
}
const load = (deckId: number, signal?: AbortSignal) =>
  request("filteredOptions", { deckId }, signal);
export function FilteredBuilder(props: Props) {
  return (
    <div className="content filter-builder">
      <WorkspacePath title="Filtered deck builder" />
      <FilteredDeckForm {...props} />
    </div>
  );
}
export function FilteredDeckForm(props: Props) {
  const { source } = useAsyncRead(load, props.deckId, 0);
  return (
    <Read source={source} fallback={<SkeletonRows aria-label="Loading filter settings" rows={3} />}>
      {(fields) => <BuilderForm {...props} options={fields} />}
    </Read>
  );
}
function initialDraft(options: FilteredOptions, seed?: FilterSeed) {
  if (!seed) return options.draft;
  const terms = [...options.draft.terms];
  terms[seed.term] = { ...(terms[seed.term] ?? options.second), search: seed.search };
  return { ...options.draft, terms };
}
interface BuilderFormProps extends Props {
  /** Settings that control this operation. */
  options: FilteredOptions;
}

export function BuilderForm({
  options,
  seed,
  building,
  searches,
  refresh,
  close,
  built,
}: BuilderFormProps) {
  const [{ draft, busy, preview, error, failed }, dispatch] = useReducer(
    reduce,
    undefined,
    (): State => ({
      draft: initialDraft(options, seed),
    }),
  );
  const previewHeading = useRef<HTMLHeadingElement>(null);
  useExitGuard(
    "Filtered deck",
    JSON.stringify(draft) !== JSON.stringify(initialDraft(options, seed)),
    !!busy,
  );
  const patch = (delta: Partial<FilteredDraft>) => dispatch({ type: "patch", delta });
  const changeTerm = (index: number, delta: Partial<FilterTerm>) =>
    patch({ terms: draft.terms.map((t, i) => (i === index ? { ...t, ...delta } : t)) });
  async function run(action: "preview" | "build") {
    dispatch({ type: "busy", value: action });
    if (action === "build") building?.(true);
    try {
      if (action === "build") built((await request("buildFilter", draft)).id);
      else {
        const result = await request("previewFilter", draft);
        dispatch({ type: "preview", result });
        if (window.matchMedia("(max-width: 950px)").matches) {
          requestAnimationFrame(() => {
            previewHeading.current?.focus({ preventScroll: true });
            previewHeading.current?.scrollIntoView({ block: "start" });
          });
        }
      }
    } catch (e) {
      if (action === "build") building?.(false);
      dispatch({ type: "error", message: (e as Error).message });
    }
  }
  return (
    <FieldSet
      className="filter-workbench grid min-w-0 grid-cols-1 items-start gap-3 min-[951px]:grid-cols-[minmax(0,1fr)_clamp(250px,25%,330px)]"
      disabled={!!busy}
      aria-busy={!!busy}
    >
      <div className="min-w-0 rounded-panel border border-line bg-surface [&_.filter-preview]:border-t [&_.filter-preview]:border-line">
        <div className="filter-queries">
          {draft.terms.map((term, i) =>
            seed?.setTitle && seed.term === i ? (
              <div key={i} className="grid gap-1 p-4 text-control">
                <strong className="break-words">{seed.setTitle}</strong>
                <span className="text-muted-foreground">
                  Uses the current results from this study set. Suspended and buried cards are
                  excluded.
                </span>
              </div>
            ) : (
              <SearchExpression
                key={i}
                value={term.search}
                change={(search) => changeTerm(i, { search })}
                searches={searches}
                autoFocus={seed?.term === i}
                secondary={!!i}
                saved={refresh}
              />
            ),
          )}
          {failed === "preview" && error && <FieldError>{error}</FieldError>}
        </div>

        <PreviewTable
          actions={
            <Button type="submit" form="filter-settings" value="preview" variant="outline">
              <ListFilter />
              {busy === "preview" ? "Previewing…" : "Preview cards"}
            </Button>
          }
          headingRef={previewHeading}
          result={preview}
          random={draft.terms.some((t) => t.order === 1)}
        />
      </div>
      <form
        className="filter-config"
        id="filter-settings"
        onSubmit={(e) => {
          e.preventDefault();
          const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          void run(button?.value === "preview" ? "preview" : "build");
        }}
      >
        <FilterSettings draft={draft} options={options} patch={patch} changeTerm={changeTerm} />
        <footer>
          {failed === "build" && error && <FieldError>{error}</FieldError>}
          <Button type="submit" value="build">
            <Layers2 />
            {busy === "build"
              ? "Building…"
              : draft.deckId
                ? "Save and rebuild"
                : "Create filtered deck"}
          </Button>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
        </footer>
      </form>
    </FieldSet>
  );
}
