import { type RunAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import { validTagCatalogAction, type Commands, type TagCatalogAction } from "@orbit/contracts";
import { Button } from "@orbit/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@orbit/ui/components/ui/field";
import { Input } from "@orbit/ui/components/ui/input";
import { DialogFooter } from "@orbit/ui/components/ui/dialog";
import { request } from "../../../lib/api";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@orbit/ui/components/ui/tabs";
import { OrganizeTags } from "./organize-tags";
import { TagPicker } from "./tag-picker";

type Catalog = Commands["tagCatalog"]["output"];
interface State {
  /** Available entries for the current collection. */
  catalog: Catalog;
  /** Name identifying this tag catalog form. */
  name: string | null;
  /** Proposed name after the rename. */
  newName: string;
  /** Whether removal is in progress. */
  removing: boolean;
  /** Failure to report for the current operation. */
  error: string;
  /** Current progress or outcome. */
  status: string;
  /** Handle used to reverse the last change. */
  undoTicket?: string;
}
function receiptMessage(action: TagCatalogAction, count: number) {
  if (action.kind === "clear")
    return count ? `Cleared ${count} unused ${count === 1 ? "tag" : "tags"}.` : "No unused tags.";
  const notes = `${count} ${count === 1 ? "note" : "notes"}`;
  if (action.kind === "move")
    return count
      ? `Moved tags to ${action.parent ? "“" + action.parent + "”" : "the top level"} on ${notes}.`
      : "No notes use the selected branches.";
  return action.kind === "remove"
    ? `Removed “${action.name}”. ${notes} updated.`
    : count
      ? `Renamed “${action.name}” on ${notes}.`
      : "No notes use this tag.";
}
interface TagCatalogFormProps {
  /** Starting value before any local edits. */
  initial: Catalog;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Starts work through the shared action controller. */
  runAction: RunAction;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Name supplied when the view opens. */
  initialName?: string;
}

export function TagCatalogForm({
  initial,
  busy,
  runAction,
  refresh,
  initialName,
}: TagCatalogFormProps) {
  const [s, patch] = useReducer((s: State, update: Partial<State>) => ({ ...s, ...update }), {
    catalog: initial,
    name: initialName && initial.names.includes(initialName) ? initialName : null,
    newName: initialName && initial.names.includes(initialName) ? initialName : "",
    removing: false,
    error: "",
    status: "",
  });
  async function apply(action: TagCatalogAction | "undo") {
    return (
      (await runAction(async (signal) => {
        patch({ error: "" });
        try {
          if (action === "undo") {
            if (!s.undoTicket) return false;
            await request("undoTags", { ticket: s.undoTicket }, signal);
            patch({ status: "Tag change undone.", undoTicket: undefined });
          } else {
            const receipt = await request(
              "changeTagCatalog",
              { ticket: s.catalog.ticket, action },
              signal,
            );
            patch({
              status: receiptMessage(action, receipt.changed),
              undoTicket: receipt.undoTicket,
            });
          }
          refresh();
          const catalog = await request("tagCatalog", {}, signal);
          const preferred = action !== "undo" && action.kind === "rename" ? action.newName : s.name;
          const name = preferred && catalog.names.includes(preferred) ? preferred : null;
          patch({ catalog, name, newName: name ?? "", removing: false });
          return true;
        } catch (error) {
          patch({ error: (error as Error).message });
          return false;
        }
      })) ?? false
    );
  }
  const rename: TagCatalogAction = { kind: "rename", name: s.name ?? "", newName: s.newName };
  return (
    <Tabs defaultValue="edit">
      <TabsList aria-label="Tag management">
        <TabsTrigger value="edit">Edit</TabsTrigger>
        <TabsTrigger value="organize">Organize</TabsTrigger>
      </TabsList>
      {s.error && <FieldError role="alert">{s.error}</FieldError>}
      {s.status && (
        <div className="flex items-center justify-between gap-2 text-control">
          <span role="status" className="wrap-anywhere">
            {s.status}
          </span>
          {s.undoTicket && (
            <Button size="xs" variant="outline" disabled={busy} action={() => apply("undo")}>
              Undo
            </Button>
          )}
        </div>
      )}
      <TabsContent value="organize">
        <OrganizeTags
          names={s.catalog.names}
          busy={busy}
          move={(names, parent) => apply({ kind: "move", names, parent })}
        />
      </TabsContent>
      <TabsContent value="edit" className="grid gap-3">
        <div className="grid min-w-0 gap-3">
          <TagPicker
            names={s.catalog.names}
            value={s.name}
            disabled={busy}
            change={(name) => patch({ name, newName: name ?? "", removing: false, error: "" })}
          />
          {s.name &&
            (s.removing ? (
              <p className="text-body wrap-anywhere">
                Remove <strong>{s.name}</strong> and its subtags from every note that uses them?
              </p>
            ) : (
              <Field className="gap-1.5">
                <FieldLabel htmlFor="tag-full-name">Full tag name</FieldLabel>
                <Input
                  id="tag-full-name"
                  disabled={busy}
                  value={s.newName}
                  onChange={(e) => patch({ newName: e.target.value })}
                  aria-describedby="tag-rename-help"
                />
                <FieldDescription id="tag-rename-help">
                  Use :: to nest tags. Renaming includes all subtags.
                </FieldDescription>
              </Field>
            ))}
        </div>
        <DialogFooter className="flex-row flex-wrap items-center">
          {s.removing && s.name ? (
            <>
              <Button variant="outline" disabled={busy} onClick={() => patch({ removing: false })}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                action={() => apply({ kind: "remove", name: s.name! })}
              >
                Remove tag
              </Button>
            </>
          ) : (
            <>
              <Button
                className="mr-auto"
                variant="ghost"
                disabled={busy || !s.catalog.names.length}
                action={() => apply({ kind: "clear" })}
              >
                Clear unused tags
              </Button>
              {s.name && (
                <>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => patch({ removing: true })}
                  >
                    Remove…
                  </Button>
                  <Button
                    disabled={busy || s.name === s.newName || !validTagCatalogAction(rename)}
                    action={() => apply(rename)}
                  >
                    Rename
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
      </TabsContent>
    </Tabs>
  );
}
