import { DeckCover } from "@orbit/ui/components/deck-cover";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@orbit/ui/components/ui/empty";
import { AudioLines, History, Play, Search } from "lucide-react";
import type { ReactNode } from "react";

type Artwork = "media" | "backups" | "check";

function CollectionArt({ kind }: { kind: Artwork }) {
  return (
    <div className="collection-art" data-art={kind} aria-hidden="true">
      {kind === "media" ? (
        <>
          <span className="sound-tile">
            <AudioLines />
          </span>
          <DeckCover tone="iris" large />
          <span className="play-tile">
            <Play fill="currentColor" />
          </span>
        </>
      ) : (
        <>
          <DeckCover tone={kind === "backups" ? "amber" : "iris"} large />
          <DeckCover tone="teal" large />
          {kind === "backups" ? (
            <span className="archive-box">
              <History />
            </span>
          ) : (
            <Search className="inspection-lens" />
          )}
        </>
      )}
    </div>
  );
}

export function CollectionIntro({
  art,
  title,
  description,
  children,
}: {
  art: Artwork;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Empty className="collection-intro gap-5 px-3 pt-[clamp(32px,32dvh-100px,220px)]">
      <EmptyHeader>
        <EmptyMedia>
          <CollectionArt kind={art} />
        </EmptyMedia>
        <EmptyTitle className="text-title" role="heading" aria-level={2}>
          {title}
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>{children}</EmptyContent>
    </Empty>
  );
}
