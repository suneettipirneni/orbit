import { useEffect, useEffectEvent, useState } from "react";
import { Alert, AppState } from "react-native";
import { db, type Grade } from "./collection";

// Deliver each change in display order, including a dismissal immediately
// followed by another deck. Never let a delayed cleanup clear the new turn.
let updates = Promise.resolve();
function publish(token: string | null, revealed = false, busy = false, nearby = false) {
  updates = updates.then(() => db.watchPresentation(token, revealed, busy, nearby)).catch(() => {});
}

export function useWatchReview(
  token: string | null,
  revealed: boolean,
  busy: boolean,
  reveal: () => void,
  rate: (grade: Grade) => void,
) {
  const [nearby, setNearby] = useState(false);
  const press = useEffectEvent((event: { token: string; action: Grade | "reveal" }) => {
    if (!token || busy || event.token !== token) return;
    // Reuse the on-screen controls' transition lock, sync receipts and undo.
    if (event.action === "reveal") {
      if (!revealed) reveal();
    } else if (revealed) rate(event.action);
  });
  useEffect(() => {
    const control = db.addListener("onWatchReview", (event) => press(event));
    const pair = db.addListener("onWatchPair", ({ id }) => {
      if (!id) {
        setNearby(false);
        Alert.alert("Remote unavailable", "Check Bluetooth and Orbit’s Bluetooth permission.");
        return;
      }
      Alert.alert(
        "Allow Apple Watch?",
        "Allow the nearby watch to reveal and rate cards for this review?",
        [
          { text: "Cancel", style: "cancel", onPress: () => setNearby(false) },
          { text: "Allow", onPress: () => db.approveWatch(id) },
        ],
      );
    });
    const state = AppState.addEventListener("change", (next) => {
      if (next === "background") setNearby(false);
    });
    return () => {
      control.remove();
      pair.remove();
      state.remove();
      publish(null);
    };
  }, []);
  useEffect(() => {
    publish(token, revealed, busy, nearby);
  }, [token, revealed, busy, nearby]);
  return { nearby, toggle: () => setNearby((enabled) => !enabled) };
}
