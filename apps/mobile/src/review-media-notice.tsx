import { Text, View } from "react-native";
import { reviewMedia, useMediaRevision, useReviewMediaAvailability } from "@orbit/study-sync/react";
import { db, type Face } from "./collection";
import { Button, s } from "./ui";

const check = (names: string[]) => db.reviewMediaReady(names);

// A missing attachment is a reason to offer a choice. The rest of the
// prompt can still be usable, so never dismiss or rate it automatically.
interface ReviewMediaNoticeProps {
  /** Rendered side of the current card. */
  face: Face;
  /** Whether the answer has been shown. */
  revealed: boolean;
  /** Whether an operation is still in progress. */
  busy: boolean;
  /** Defers the current card without recording an answer. */
  deferCard: () => void;
}

export function ReviewMediaNotice({ face, revealed, busy, deferCard }: ReviewMediaNoticeProps) {
  const { names, keys } = reviewMedia(revealed ? [face.front, face.back] : [face.front]);
  const revision = useMediaRevision(keys);
  const { warning } = useReviewMediaAvailability(names, revision, check);
  if (!warning) return null;
  return (
    <View style={{ gap: 4 }}>
      <Text accessibilityLiveRegion="polite" style={[s.sub, { textAlign: "center" }]}>
        {warning}
      </Text>
      <Button secondary label="Bury until tomorrow" disabled={busy} press={deferCard} />
    </View>
  );
}
