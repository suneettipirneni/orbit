import { useMemo } from "react";
import { Text, View } from "react-native";
import { reviewMedia, useMediaRevision, useReviewMediaAvailability } from "@orbit/study-sync/react";
import { db, type Face } from "./collection";
import { Button, s } from "./ui";

const check = (names: string[]) => db.reviewMediaReady(names);

// A missing attachment is a reason to offer a choice. The rest of the
// prompt can still be usable, so never dismiss or rate it automatically.
export function ReviewMediaNotice({
  face,
  revealed,
  busy,
  deferCard,
}: {
  face: Face;
  revealed: boolean;
  busy: boolean;
  deferCard: () => void;
}) {
  const { names, keys } = useMemo(
    () => reviewMedia(revealed ? [face.front, face.back] : [face.front]),
    [revealed, face],
  );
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
