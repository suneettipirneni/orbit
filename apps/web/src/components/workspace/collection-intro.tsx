import { DeckCover } from "@orbit/ui/components/deck-cover";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@orbit/ui/components/ui/empty";
import { AudioLines, Clock3, History, Play, Search } from "lucide-react";
import type { ReactNode } from "react";

type Artwork = "media" | "backups" | "check" | "history";

interface CollectionArtProps {
  /** Discriminator used to interpret this collection art. */
  kind: Artwork;
}

export function CollectionArt({ kind }: CollectionArtProps) {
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
          <DeckCover tone={kind === "backups" ? "indigo" : "iris"} large />
          <DeckCover tone="teal" large />
          {kind === "backups" ? (
            <span className="archive-box">
              <History />
            </span>
          ) : kind === "history" ? (
            <Clock3 className="history-dial" />
          ) : (
            <Search className="inspection-lens" />
          )}
        </>
      )}
    </div>
  );
}

interface CollectionIntroProps {
  /** Cover illustration and styling for this deck. */
  art: Artwork;
  /** Heading shown to the user. */
  title: string;
  /** Supporting text that explains the choice. */
  description: string;
  /** Content rendered inside this component. */
  children: ReactNode;
}

export function CollectionIntro({ art, title, description, children }: CollectionIntroProps) {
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
