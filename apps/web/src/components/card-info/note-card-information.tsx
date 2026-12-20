import { useAsyncRead } from "@orbit/react-hooks";
import { useState } from "react";
import { loadNoteDetails } from "../card-browser/use-note-fields";
import { CardInformation } from "./card-information";

interface Props {
  /** Identifier of the underlying note. */
  noteId: number;
  /** Whether the desktop host is available. */
  desktop: boolean;
  /** Version used to detect changes to the note card information. */
  revision: number;
  /** Returns to the preceding view. */
  onBack: () => void;
  /** Opens the selected item for editing. */
  onEdit: (cardId: number) => void;
}

export function NoteCardInformation({ noteId, desktop, revision, onBack, onEdit }: Props) {
  const { data: note, error } = useAsyncRead(loadNoteDetails, noteId, revision);
  const [selected, select] = useState<number>();
  const cards = note?.cards;
  const index = Math.max(0, cards?.findIndex((card) => card.id === selected) ?? 0);
  return (
    <CardInformation
      cardId={cards?.[index]?.id}
      position={cards?.length ? index : undefined}
      total={cards?.length}
      detail={cards?.length ? `Card ${index + 1} of ${cards.length}` : undefined}
      emptyMessage="This note has no cards."
      error={error}
      desktop={desktop}
      revision={revision}
      previewSearch={{ query: "nid:" + noteId, scope: "all" }}
      onBack={onBack}
      onEdit={onEdit}
      onStep={(direction) => {
        const next = cards?.[index + direction];
        if (next) select(next.id);
      }}
    />
  );
}
