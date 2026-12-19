import { requireNativeView } from "expo";
import type { NativeSyntheticEvent, ViewProps } from "react-native";
import type { Grade } from "./collection";
import { reviewShortcut, type ReviewKey } from "./review-shortcut";

type ShortcutEvent = NativeSyntheticEvent<{ key: ReviewKey; presentation: string }>;

const NativeReviewKeys = requireNativeView<
  ViewProps & {
    presentation: string;
    onShortcut: (event: ShortcutEvent) => void;
  }
>("OrbitAnki", "ReviewKeysView");

export function ReviewKeys({
  id,
  revealed,
  enabled,
  reveal,
  rate,
}: {
  id: string;
  revealed: boolean;
  enabled: boolean;
  reveal: () => void;
  rate: (grade: Grade) => void;
}) {
  // A delayed key event may only act on the same side of the same turn.
  const presentation = enabled ? id + (revealed ? ":answer" : ":question") : "";
  return (
    <NativeReviewKeys
      aria-hidden
      style={{ position: "absolute", width: 1, height: 1 }}
      presentation={presentation}
      onShortcut={({ nativeEvent }: ShortcutEvent) => {
        if (!enabled || nativeEvent.presentation !== presentation) return;
        const action = reviewShortcut(nativeEvent.key, revealed);
        if (action === "reveal") reveal();
        else if (action) rate(action);
      }}
    />
  );
}
