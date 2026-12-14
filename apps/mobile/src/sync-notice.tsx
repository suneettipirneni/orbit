import {
  describeInitialMedia,
  useMediaStatus,
  useSyncClient,
  useSyncStatus,
} from "@orbit/react-hooks";
import { Text } from "react-native";
import { router } from "expo-router";
import { Button, s } from "./ui";

// Keep transfer progress outside the list and the review subscription.
export function SyncNotice() {
  const client = useSyncClient();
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
  const notice =
    useSyncStatus((state) => {
      if (!state.offline) return "";
      if (!state.pending) return "Offline · Saved on this device";
      return state.pending === 1
        ? "Offline · One change saved on this device"
        : "Offline · " + state.pending + " changes saved on this device";
    }) || media;
  return (
    <>
      {(denied || mediaDenied) && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            Sync access expired or revoked · Saved on this device
          </Text>
          <Button secondary label="Retry sync" press={() => client.syncNow()} />
        </>
      )}
      {!!progress && !denied && <Text style={s.sub}>{progress}</Text>}
      {count > 0 ? (
        <Button
          secondary
          label={count === 1 ? "Compare one saved change" : "Compare " + count + " saved changes"}
          press={() => router.push("/conflicts")}
        />
      ) : !denied && !mediaDenied && notice ? (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {notice}
        </Text>
      ) : null}
    </>
  );
}
