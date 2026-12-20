import { AttachmentHistory } from "../sync/attachment-history";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { CollectionIntro } from "../workspace/collection-intro";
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

interface MediaLibraryProps {
  /** Delivers the completed media check report. */
  checked: (report: MediaCheck) => void;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Version used to detect changes to the media library. */
  revision: number;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Updates the controlled visibility. */
  setOpen: (open: boolean) => void;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
}

export function MediaLibrary({
  checked,
  profile,
  revision,
  wide,
  open,
  setOpen,
  browse,
}: MediaLibraryProps) {
  const {
    s,
    patch,
    source,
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

  const addFile = (
    <Button disabled={s.busy} action={() => pick()}>
      <Plus />
      Add file…
    </Button>
  );
  return (
    <div className="workspace-body media-workspace">
      <section className="content media-library">
        <WorkspacePath
          title="Collection media"
          detail={
            files.length > 0 && (
              <>
                {files.length.toLocaleString()} {files.length === 1 ? "file" : "files"} ·{" "}
                {fileSize(files.reduce((total, file) => total + file.size, 0))}
              </>
            )
          }
        >
          <div className="actions media-actions">
            <Button disabled={s.busy} variant="outline" action={() => check()}>
              <Check />
              Check media
            </Button>
            {(files.length > 0 || error) && addFile}
          </div>
        </WorkspacePath>
        <AttachmentHistory />
        {(error || s.error) && (
          <Alert variant="destructive">
            <AlertDescription>{s.error || error}</AlertDescription>
          </Alert>
        )}
        <section className="mt-3 min-w-0" aria-label="Media files">
          <Read
            source={source}
            fallback={<SkeletonRows aria-label="Loading media" rows={5} />}
            failure={() => null}
          >
            {() =>
              !files.length ? (
                <CollectionIntro
                  art="media"
                  title="No media files yet"
                  description="Add images, audio, or video to use in your notes."
                >
                  {addFile}
                </CollectionIntro>
              ) : (
                <>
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
                    ) : (
                      <ResultMessage
                        icon={<Image aria-hidden="true" />}
                        description="Try another search or clear your filters."
                        action={
                          <Button
                            variant="secondary"
                            onClick={() => change({ query: "", kind: "All" })}
                          >
                            Clear filters
                          </Button>
                        }
                      >
                        No files match these filters.
                      </ResultMessage>
                    )}
                    {filtered.length > 0 && (
                      <Pagination
                        className="mt-4 items-center justify-end gap-2"
                        aria-label="Media pages"
                      >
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
                </>
              )
            }
          </Read>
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
          replace={() => pick(chosen)}
        />
      )}
    </div>
  );
}
