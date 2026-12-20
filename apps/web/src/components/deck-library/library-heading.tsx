import { WorkspacePath } from "../workspace/workspace-path";
import { Button } from "@orbit/ui/button";

import { FolderPlus, Plus, SlidersHorizontal } from "lucide-react";

interface LibraryHeadingProps {
  /** Time when the event occurred. */
  timestamp: number;
  /** Opens the field manager. */
  manageFields: () => void;
  /** Starts deck creation. */
  newDeck: () => void;
  /** Starts a new note. */
  addNote: () => void;
}

export function LibraryHeading({ timestamp, manageFields, newDeck, addNote }: LibraryHeadingProps) {
  return (
    <WorkspacePath
      title="Deck library"
      detail={
        <time className="library-date">
          {new Intl.DateTimeFormat(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
          }).format(timestamp)}
        </time>
      }
    >
      <div className="actions library-actions">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Manage fields…"
          title="Manage fields…"
          onClick={manageFields}
        >
          <SlidersHorizontal />
        </Button>
        <Button variant="ghost" onClick={newDeck} title="New deck">
          <FolderPlus data-icon="inline-start" />
          <span className="max-[440px]:sr-only">New deck</span>
        </Button>
        <Button variant="outline" onClick={addNote} title="Add note">
          <Plus data-icon="inline-start" />
          <span className="max-[380px]:sr-only">Add note</span>
        </Button>
      </div>
    </WorkspacePath>
  );
}
