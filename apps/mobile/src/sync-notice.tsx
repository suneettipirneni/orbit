// A successful local save and a successful upload are separate events.
// Short delays need no warning. Use the client's shared timer for longer
// delays so moving between screens does not hide a growing offline queue.
// Access or version problems need a different message because waiting
// for a stronger connection alone cannot resolve them.

import {
  describeInitialMedia,
  describeMediaRecovery,
  describeSyncUpdate,
} from "@orbit/sync-client";
import {
  useMediaStatus,
  usePendingNotice,
  useProfilePause,
  useSyncClient,
  useSyncStatus,
} from "@orbit/sync-client/react";
import { Text } from "react-native";
import { router } from "expo-router";
import { Button, s } from "./ui";

// Keep transfer progress outside the list and the review subscription.
export function SyncNotice() {
  const pause = useProfilePause();
  const client = useSyncClient();
  const update = useSyncStatus(describeSyncUpdate);
  const mediaRecovery = useMediaStatus(describeMediaRecovery);
  const recovery = update || mediaRecovery;
  const denied = useSyncStatus((state) => state.accessDenied);
  const mediaDenied = useMediaStatus((state) => state.accessDenied);
  const progress = useMediaStatus(describeInitialMedia);
  const savedFiles = useMediaStatus((state) => state.conflicts);
  const media = useMediaStatus((state) => {
    if (state.seedRemaining) return "";
    if (state.offline) return "Attachment sync unavailable";
    return state.pending || state.receiving ? "Syncing attachments…" : "";
  });
  const count = useSyncStatus((state) => state.conflicts);
  const notice = usePendingNotice();
  const held = pause.state === "paused" || pause.state === "error" || pause.state === "saving";
  return (
    <>
      {pause.state === "error" && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            Couldn’t verify the sync setting. Transfers are paused.
          </Text>
          <Button secondary label="Check sync setting" press={pause.retry} />
        </>
      )}
      {pause.state === "paused" && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            {notice || "Sync paused. Changes stay on this device."}
          </Text>
          <Button secondary label="Resume sync" press={() => void pause.setPaused(false)} />
        </>
      )}
      {!held && (recovery || denied || mediaDenied) && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            {recovery || "Sync paused. Changes are saved here. Check device approval."}
          </Text>
          <Button secondary label="Retry sync" press={() => client.syncNow()} />
        </>
      )}
      {!held && !!progress && !recovery && !denied && <Text style={s.sub}>{progress}</Text>}
      {!held && !!notice && !denied && !mediaDenied && (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {notice}
        </Text>
      )}
      {savedFiles > 0 && (
        <Button
          secondary
          label={"Saved attachment versions (" + savedFiles + ")"}
          press={() => router.push("/attachment-history")}
        />
      )}
      {count > 0 ? (
        <Button
          secondary
          label={count === 1 ? "Compare one saved change" : "Compare " + count + " saved changes"}
          press={() => router.push("/conflicts")}
        />
      ) : !held && !recovery && !denied && !mediaDenied && !notice && media ? (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {media}
        </Text>
      ) : null}
    </>
  );
}
