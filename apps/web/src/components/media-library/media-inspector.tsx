import { useAsyncRead } from "@orbit/react-hooks";
import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Read } from "../../lib/async-content";
import { Alert, AlertDescription } from "@orbit/ui/components/ui/alert";
import { Badge } from "@orbit/ui/components/ui/badge";
import { useState } from "react";
import { Layers2, Play, Replace, SquareArrowOutUpRight, X } from "lucide-react";
import type { MediaFile } from "@orbit/contracts";
import { DetailDrawer } from "@orbit/ui/detail-drawer";
import { Button } from "@orbit/ui/button";
import { request } from "../../lib/api";
import { dateTime, fileSize } from "../backups/format";
import { AttachmentPlayer } from "../note-editor/attachment-player";
import { MediaArt } from "./media-art";

interface MediaInspectorProps {
  /** File selected for this operation. */
  file: MediaFile;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Version used to detect changes to the media inspector. */
  revision: number;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Dismisses the current surface. */
  close: () => void;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
  /** Starts replacement of the selected media file. */
  replace: () => void;
}

export function MediaInspector({
  file,
  profile,
  revision,
  wide,
  busy,
  close,
  browse,
  replace,
}: MediaInspectorProps) {
  const {
    source,
    data: usage,
    error,
  } = useAsyncRead(
    (name: string, signal: AbortSignal) => request("mediaUsage", { profile, name }, signal),
    file.name,
    revision,
  );
  const [playing, setPlaying] = useState(false);
  const focus = () => document.getElementById("media-" + file.name);
  return (
    <DetailDrawer
      inline={wide}
      open
      title={file.name}
      description={file.kind + " · " + fileSize(file.size)}
      onOpenChange={(open) => {
        if (!open) {
          close();
          if (wide) focus()?.focus();
        }
      }}
      returnFocus={focus}
      closeIcon={<X />}
      actions={
        <>
          <Button disabled={busy} action={replace}>
            <Replace />
            Replace file…
          </Button>
          <Button
            variant="outline"
            disabled={!usage?.notes.length}
            onClick={() => usage && browse("nid:" + usage.notes.join(","))}
          >
            <SquareArrowOutUpRight />
            View notes
          </Button>
        </>
      }
    >
      <section className="media-preview" aria-label="File preview">
        {playing ? (
          <AttachmentPlayer name={file.name} close={() => setPlaying(false)} />
        ) : (
          <>
            <MediaArt detailed profile={profile} file={file} />
            {(file.kind === "Audio" || file.kind === "Video") && (
              <Button variant="outline" onClick={() => setPlaying(true)}>
                <Play />
                Play {file.kind.toLowerCase()}
              </Button>
            )}
          </>
        )}
      </section>
      <dl className="media-properties">
        <dt>File type</dt>
        <dd>{file.name.includes(".") ? file.name.split(".").at(-1)?.toUpperCase() : file.kind}</dd>
        <dt>Size</dt>
        <dd>{fileSize(file.size)}</dd>
        <dt>Modified</dt>
        <dd>{dateTime(file.modified)}</dd>
      </dl>
      <section className="session media-usage">
        <h3>Used in notes</h3>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : (
          <Read
            key={file.name}
            source={source}
            fallback={<SkeletonRows aria-label="Finding references" rows={2} />}
          >
            {(usage) => (
              <>
                <p>
                  {usage.notes.length.toLocaleString()}{" "}
                  {usage.notes.length === 1 ? "note" : "notes"} · {usage.cards.toLocaleString()}{" "}
                  {usage.cards === 1 ? "card" : "cards"}
                </p>
                {usage.decks.map((deck) => (
                  <div className="media-deck" key={deck.name}>
                    <Layers2 />
                    <span>{deck.name}</span>
                    <small>{deck.cards}</small>
                  </div>
                ))}
                {usage.tags.length > 0 && (
                  <section className="session">
                    <h3>Note tags</h3>
                    <div className="media-tags">
                      {usage.tags.map((tag) => (
                        <Badge key={tag} variant="secondary">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </section>
                )}
                {usage.noteTypes.length > 0 && (
                  <section className="session">
                    <h3>Referenced by templates</h3>
                    <p>{usage.noteTypes.join(", ")}</p>
                  </section>
                )}
              </>
            )}
          </Read>
        )}
      </section>
    </DetailDrawer>
  );
}
