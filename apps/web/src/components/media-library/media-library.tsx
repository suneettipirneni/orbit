import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { fileSize } from "../backups/format";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Pagination, PaginationContent, PaginationItem } from "@orbit/ui/components/ui/pagination";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { WorkspacePath } from "../workspace/workspace-path";
import { Image, Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { MediaCheck } from "@orbit/contracts";
import { useMediaLibrary } from "./use-media-library";
import { AssetCollection } from "./asset-collection";
import { MediaInspector } from "./media-inspector";
import { MediaToolbar } from "./media-toolbar";

export function MediaLibrary({
  checked,
  profile,
  revision,
  wide,
  open,
  setOpen,
  browse,
}: {
  checked: (report: MediaCheck) => void;
  profile: string;
  revision: number;
  wide: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
  browse: (query: string) => void;
}) {
  const {
    s,
    patch,
    loaded,
    error,
    files,
    filtered,
    visible,
    chosen,
    last,
    page,
    pageSize,
    change,
    pick,
    check,
  } = useMediaLibrary(profile, revision, setOpen, checked);
  return (
    <div className="workspace-body media-workspace">
      <section className="content media-library">
        <WorkspacePath
          title="Collection media"
          detail={
            loaded && (
              <>
                {files.length.toLocaleString()} {files.length === 1 ? "file" : "files"} ·{" "}
                {fileSize(files.reduce((total, file) => total + file.size, 0))}
              </>
            )
          }
        >
          <div className="actions media-actions">
            <Button disabled={s.busy} variant="outline" onClick={() => void check()}>
              <Check />
              Check media
            </Button>
            <Button disabled={s.busy} onClick={() => void pick()}>
              <Plus />
              Add file…
            </Button>
          </div>
        </WorkspacePath>
        {(error || s.error) && (
          <Alert variant="destructive">
            <AlertDescription>{s.error || error}</AlertDescription>
          </Alert>
        )}
        <header className="mt-3">
          <ScreenTitle className="sr-only">Collection media</ScreenTitle>
        </header>
        <section className="min-w-0" aria-label="Media files">
          <div className="min-w-0 pb-4">
            <MediaToolbar
              files={files}
              query={s.query}
              kind={s.kind}
              sort={s.sort}
              list={s.list}
              search={(query) => change({ query })}
              filter={(kind) => change({ kind })}
              view={(list) => patch({ list })}
              order={(sort) => change({ sort })}
            />
          </div>
          <div className="min-w-0 border-t border-border pt-4">
            {visible.length ? (
              <AssetCollection
                files={visible}
                profile={profile}
                selected={open ? chosen?.name : undefined}
                list={s.list}
                select={(file) => {
                  patch({ selected: file.name });
                  setOpen(true);
                }}
              />
            ) : !loaded ? (
              !error && (
                <p role="status" className="empty">
                  Loading media…
                </p>
              )
            ) : (
              <ResultMessage
                icon={<Image aria-hidden="true" />}
                description={
                  files.length
                    ? "Try another search or clear your filters."
                    : "Add images, audio, or other attachments for your notes."
                }
                action={
                  files.length > 0 ? (
                    <Button variant="secondary" onClick={() => change({ query: "", kind: "All" })}>
                      Clear filters
                    </Button>
                  ) : null
                }
              >
                {files.length ? "No files match these filters." : "No media files yet"}
              </ResultMessage>
            )}
            {filtered.length > 0 && (
              <Pagination className="mt-4 items-center justify-end gap-2" aria-label="Media pages">
                <span>
                  {page * pageSize + 1}–{page * pageSize + visible.length} of{" "}
                  {filtered.length.toLocaleString()}
                </span>
                <PaginationContent>
                  <PaginationItem>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label="Previous media page"
                      disabled={!page}
                      onClick={() => change({ page: page - 1 })}
                    >
                      <ChevronLeft />
                    </Button>
                  </PaginationItem>
                  <PaginationItem>
                    <Button
                      size="icon-sm"
                      variant="outline"
                      aria-label="Next media page"
                      disabled={page >= last}
                      onClick={() => change({ page: page + 1 })}
                    >
                      <ChevronRight />
                    </Button>
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        </section>
      </section>
      {open && chosen && (
        <MediaInspector
          key={chosen.name + chosen.version}
          file={chosen}
          profile={profile}
          revision={revision + s.revision}
          wide={wide}
          busy={s.busy}
          close={() => setOpen(false)}
          browse={browse}
          replace={() => void pick(chosen)}
        />
      )}
    </div>
  );
}
