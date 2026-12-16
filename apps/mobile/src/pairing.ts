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

async function pair(mode: "pair" | "recover" | "rotate" | "rebuild" = "pair") {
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
      await db.rebuildOrbit(uri);
      Alert.alert(
        "Paired collection recovered",
        "Close and reopen Orbit to check reviews and conflicts. The previous copy is archived on this device.",
      );
    } else if (mode === "rotate") {
      await db.rotateOrbit(uri);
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
    } else {
      await db.pairOrbit(uri);
      restart(true);
    }
  } finally {
    if (temporary.exists) temporary.delete();
  }
}

export function managePairing(begin: (work: () => Promise<void>) => void) {
  if (!db.hasOrbitProfile()) {
    Alert.alert(
      "Pair with Orbit Sync?",
      "Orbit works without an account or sync server. To try experimental sync, choose a private invitation from a Mac you trust. After restart, Orbit opens a separate copy and downloads media as you study. Your current cards stay here.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Choose invitation", onPress: () => begin(pair) },
      ],
    );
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
