import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { LatexSettingsDialog } from "./latex-settings-dialog";
import { TypeChangeNotice } from "./type-change-notice";
import { RestoreTypeDialog } from "./restore-type-dialog";
import { TypeDeletionDialog } from "./type-deletion";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { WorkspacePath } from "../workspace/workspace-path";
import { useTypeLibrary, type TypeChange } from "./use-type-library";
import { Plus } from "lucide-react";
import { Button } from "@orbit/ui/button";
import { FieldManager } from "../field-manager/field-manager";
import { NoteEditor } from "../note-editor/note-editor";
import { entryKey } from "./catalog-entry";
import { LibraryResults } from "./library-results";
import { LibraryToolbar } from "./library-toolbar";
import { LibraryEditor } from "./library-editor";
import { CreateType } from "./create-type";
import { TypeInspector } from "./type-inspector";

interface TypeLibraryProps {
  /** Profile that owns this collection or request. */
  profile: string;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Version used to detect changes to the type library. */
  revision: number;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Updates the controlled visibility. */
  setOpen: (b: boolean) => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
}

export function TypeLibrary({
  profile,
  desktop,
  revision,
  wide,
  open,
  setOpen,
  refresh,
}: TypeLibraryProps) {
  const { source, types, error, s, patch, current, idx, select, visible } = useTypeLibrary(
    profile,
    revision,
    setOpen,
  );
  function closeModal() {
    patch({ modal: undefined, target: undefined });
  }
  function openEditor(modal: "add" | "edit" | "fields" | "delete" | "latex" | "restore") {
    if (current) patch({ modal, target: { type: current.type, index: idx } });
  }
  function finishChange(change: TypeChange) {
    patch({ modal: undefined, target: undefined, selected: undefined, index: 0, change });
    setOpen(false);
    refresh();
  }
  function saved() {
    closeModal();
    refresh();
  }
  return (
    <div className="workspace-body type-workspace">
      <section className="content type-library">
        <WorkspacePath
          title="Note types & templates"
          detail={
            types && (
              <>
                {types.length} <span className="max-[440px]:hidden">note </span>types ·{" "}
                {types.reduce((n, t) => n + t.templates.length, 0)}{" "}
                <span className="max-[440px]:hidden">card </span>
                templates
              </>
            )
          }
        >
          <Button disabled={!types} onClick={() => patch({ modal: "create" })}>
            <Plus />
            New note type
          </Button>
        </WorkspacePath>
        <header className="mt-3">
          <ScreenTitle className="sr-only">Note types & templates</ScreenTitle>
        </header>
        <LibraryToolbar
          templates={s.templates}
          tab={(templates) => patch({ templates, selected: undefined, index: 0 })}
          query={s.query}
          search={(query) => patch({ query, index: 0 })}
          order={s.order}
          sort={(order) => patch({ order })}
          list={s.list}
          changeView={(list) => patch({ list })}
        />
        {s.change && (
          <TypeChangeNotice
            key={s.change.ticket ?? s.change.message}
            result={s.change}
            close={() => patch({ change: undefined })}
            restored={() => {
              patch({ change: undefined });
              refresh();
            }}
          />
        )}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <Read
            source={source}
            fallback={<SkeletonRows aria-label="Loading note types" rows={5} />}
          >
            {() =>
              visible.length ? (
                <LibraryResults
                  profile={desktop ? profile : undefined}
                  entries={visible}
                  list={s.list}
                  selected={open && current ? entryKey(current) : undefined}
                  choose={select}
                />
              ) : (
                <ResultMessage
                  action={
                    s.query && (
                      <Button variant="secondary" onClick={() => patch({ query: "", index: 0 })}>
                        Clear search
                      </Button>
                    )
                  }
                >
                  No matching {s.templates ? "card templates" : "note types"}.
                </ResultMessage>
              )
            }
          </Read>
        )}
      </section>
      {current && open && (!s.modal || wide) && (
        <TypeInspector
          revision={revision}
          profile={desktop ? profile : undefined}
          entry={current}
          index={idx}
          wide={wide}
          close={() => setOpen(false)}
          edit={() => openEditor("edit")}
          fields={() => openEditor("fields")}
          remove={() => openEditor("delete")}
          latex={() => openEditor("latex")}
          restore={() => openEditor("restore")}
          add={() => openEditor("add")}
          select={(index) =>
            patch({
              index,
              ...(s.templates
                ? { selected: entryKey({ type: current.type, index }), query: "" }
                : {}),
            })
          }
        />
      )}
      {s.modal === "latex" && s.target && (
        <LatexSettingsDialog
          key={s.target.type.id}
          type={s.target.type}
          close={closeModal}
          saved={saved}
        />
      )}
      {s.modal === "restore" && s.target && (
        <RestoreTypeDialog
          modelId={s.target.type.id}
          name={s.target.type.name}
          close={closeModal}
          restored={(name, ticket) =>
            finishChange({
              message: name + " restored to defaults.",
              ticket,
              undo: "undoRestoreType",
            })
          }
        />
      )}
      {s.modal === "delete" && s.target && (
        <TypeDeletionDialog
          modelId={s.target.type.id}
          name={s.target.type.name}
          close={closeModal}
          deleted={(name, ticket) =>
            finishChange({ message: name + " deleted.", ticket, undo: "undoDeleteType" })
          }
        />
      )}
      {s.modal === "create" && types && (
        <CreateType
          types={types}
          initial={s.selected ? current?.type.id : undefined}
          close={closeModal}
          saved={(id) => {
            patch({
              modal: undefined,
              templates: false,
              query: "",
              selected: id + "--1",
              index: 0,
            });
            setOpen(true);
            refresh();
          }}
        />
      )}
      {s.modal === "edit" && s.target && (
        <LibraryEditor
          type={s.target.type}
          index={s.target.index}
          close={closeModal}
          saved={saved}
        />
      )}
      {s.modal === "fields" && s.target && (
        <FieldManager
          profile={profile}
          initialModelId={s.target.type.id}
          close={closeModal}
          saved={saved}
        />
      )}
      {s.modal === "add" && s.target && (
        <NoteEditor initialModelId={s.target.type.id} close={closeModal} saved={saved} />
      )}
    </div>
  );
}
