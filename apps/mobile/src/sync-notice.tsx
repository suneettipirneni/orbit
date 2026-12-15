// A successful local save and a successful upload are separate events.
// Short delays need no warning. Use the client's shared timer for longer
// delays so moving between screens does not hide a growing offline queue.
// Access or version problems need a different message because waiting
// for a stronger connection alone cannot resolve them.

import {
  describeInitialMedia,
  describeMediaRecovery,
  describeSyncUpdate,
  useMediaStatus,
  usePendingNotice,
  useSyncClient,
  useSyncStatus,
} from "@orbit/react-hooks";
import { Text } from "react-native";
import { router } from "expo-router";
import { Button, s } from "./ui";

// Keep transfer progress outside the list and the review subscription.
export function SyncNotice() {
  const client = useSyncClient();
  const update = useSyncStatus(describeSyncUpdate);
  const mediaRecovery = useMediaStatus(describeMediaRecovery);
  const recovery = update || mediaRecovery;
  const denied = useSyncStatus((state) => state.accessDenied);
  const mediaDenied = useMediaStatus((state) => state.accessDenied);
  const progress = useMediaStatus(describeInitialMedia);
  const media = useMediaStatus((state) => {
    if (state.conflicts) return state.conflicts + " attachment conflicts preserved";
    if (state.seedRemaining) return "";
    if (state.offline) return "Attachment sync unavailable";
    return state.pending || state.receiving ? "Syncing attachments…" : "";
  });
  const count = useSyncStatus((state) => state.conflicts);
  const notice = usePendingNotice();
  return (
    <>
      {(recovery || denied || mediaDenied) && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            {recovery || "Sync paused. Changes are saved here. Check device approval."}
          </Text>
          <Button secondary label="Retry sync" press={() => client.syncNow()} />
        </>
      )}
      {!!progress && !recovery && !denied && <Text style={s.sub}>{progress}</Text>}
      {!!notice && !denied && !mediaDenied && (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {notice}
        </Text>
      )}
      {count > 0 ? (
        <Button
          secondary
          label={count === 1 ? "Compare one saved change" : "Compare " + count + " saved changes"}
          press={() => router.push("/conflicts")}
        />
      ) : !recovery && !denied && !mediaDenied && !notice && media ? (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {media}
        </Text>
      ) : null}
    </>
  );
}
