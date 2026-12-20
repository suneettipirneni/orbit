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

interface ReviewKeysProps {
  /** Identifier for this review keys. */
  id: string;
  /** Whether the answer has been shown. */
  revealed: boolean;
  /** Whether this behavior is active. */
  enabled: boolean;
  /** Shows the answer for the current card. */
  reveal: () => void;
  /** Applies the selected grade to the card. */
  rate: (grade: Grade) => void;
}

export function ReviewKeys({ id, revealed, enabled, reveal, rate }: ReviewKeysProps) {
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
