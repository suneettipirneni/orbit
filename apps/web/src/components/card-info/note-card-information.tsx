import { useState } from "react";
import { loadNoteDetails, useBrowserDetails } from "../card-browser/use-note-fields";
import { CardInformation } from "./card-information";

interface Props {
  noteId: number;
  desktop: boolean;
  revision: number;
  onBack: () => void;
  onEdit: (cardId: number) => void;
}

export function NoteCardInformation({ noteId, desktop, revision, onBack, onEdit }: Props) {
  const { fields: note, error } = useBrowserDetails(loadNoteDetails, noteId, revision);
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
