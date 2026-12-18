import { installExpoSnapshot } from "@orbit/sync-client/expo";
import { router } from "expo-router";
import { Alert, Linking } from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { db, report } from "./collection";

function restart(paired: boolean) {
  Alert.alert(
    "Reopen Orbit",
    paired
      ? "The paired collection will open next time. Changes here stay in the current collection."
      : "Your original collection will open next time. Your paired copy will stay on this device.",
  );
}

async function pair(mode: "recover" | "rotate" | "rebuild") {
  const result = await getDocumentAsync({ copyToCacheDirectory: true });
  if (result.canceled) return;
  const { uri, name } = result.assets[0];
  // Only the native installer decodes this invitation. Discard the picker's
  // temporary copy on every exit, leaving the original in Files untouched.
  const temporary = new File(uri);
  try {
    if (!name.toLowerCase().endsWith(".orbit"))
      throw Error("Choose the join.orbit file created on your Mac.");
    if (mode === "rebuild") {
      await installExpoSnapshot(db, "rebuild", uri);
      Alert.alert(
        "Paired collection recovered",
        "Close and reopen Orbit to check reviews and conflicts. The previous copy is archived on this device.",
      );
    } else if (mode === "rotate") {
      await installExpoSnapshot(db, "rotate", uri);
      Alert.alert(
        "New keys installed",
        "Close and reopen Orbit to use the new enrollment. The previous paired collection is archived on this device.",
      );
    } else if (mode === "recover") {
      await db.recoverOrbit(uri);
      Alert.alert(
        "Sync access restored",
        "Close and reopen Orbit to continue with your saved cards and send pending changes.",
      );
    }
  } finally {
    if (temporary.exists) temporary.delete();
  }
}

export function managePairing(begin: (work: () => Promise<void>) => void) {
  if (!db.hasOrbitProfile()) {
    router.push("/orbit-sync");
    return;
  }
  const select = (paired: boolean) => {
    try {
      db.selectOrbitProfile(paired);
      restart(paired);
    } catch (error) {
      report(error);
    }
  };
  // The same menu remains available on the library error screen. Ask
  // Keychain only when the user opens the menu. A locked device can
  // report an error here without losing access to the original library.
  try {
    if (db.needsOrbitRecovery()) {
      Alert.alert(
        "Restore sync access?",
        "Your paired collection is still here, but its key is missing. Ask the owner to revoke the old device and send a new invitation for this collection. Choose only a file you trust. Your saved changes will stay on this device.",
        [
          { text: "Choose invitation", onPress: () => begin(() => pair("recover")) },
          { text: "Original collection", onPress: () => select(false) },
          { text: "Cancel", style: "cancel" },
        ],
      );
      return;
    }
  } catch {
    Alert.alert(
      "Couldn’t check sync access",
      "Unlock your device and try again, or switch to your original collection.",
      [
        { text: "Original collection", onPress: () => select(false) },
        { text: "Cancel", style: "cancel" },
      ],
    );
    return;
  }
  function replace(mode: "rotate" | "rebuild") {
    if (!db.canRotateOrbit()) {
      Alert.alert(
        "Open your original collection first",
        "Close and reopen Orbit after switching. Then return to + → Orbit Sync. Your paired copy will stay on this device.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Original collection", onPress: () => select(false) },
        ],
      );
      return;
    }
    Alert.alert(
      mode === "rotate" ? "Switch to new keys?" : "Recover from a snapshot?",
      mode === "rebuild"
        ? "Use a new snapshot invitation from the owner if older changes are unavailable. This sends pending edits now, even when paused. Allow space for the new collection and an archive of this one."
        : "Only use a rotation invitation from your trusted owner. Orbit checks your saved changes, downloads the new collection and keeps the previous copy in an archive. Allow space for both.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Choose invitation", onPress: () => begin(() => pair(mode)) },
      ],
    );
  }
  let origin: string | null;
  try {
    origin = db.orbitAccountOrigin();
  } catch (error) {
    report(error);
    return;
  }
  Alert.alert(
    "Orbit Sync",
    "Choose which collection opens next time. Only the paired collection syncs.",
    [
      ...(db.ownsOrbit()
        ? [{ text: "Pair another device", onPress: () => router.push("/orbit-sync") }]
        : []),
      ...(origin
        ? [
            {
              text: "Account and devices",
              onPress: () => void Linking.openURL(origin).catch(report),
            },
          ]
        : []),
      { text: "Paired collection", onPress: () => select(true) },
      { text: "Switch to new keys", onPress: () => replace("rotate") },
      { text: "Recover from snapshot", onPress: () => replace("rebuild") },
      { text: "Original collection", onPress: () => select(false) },
      { text: "Cancel", style: "cancel" },
    ],
  );
}
