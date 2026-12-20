import { useButtonAction, withCleanup } from "@orbit/react-hooks";
import { useAttachmentHistory } from "@orbit/study-sync/react";
import { File } from "expo-file-system";
import { Stack, router } from "expo-router";
import { shareAsync } from "expo-sharing";
import { Suspense, useState } from "react";
import { Text, View } from "react-native";
import { attachments } from "../src/sync";
import { Button, Page, s } from "../src/ui";

export default function AttachmentHistory() {
  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Done"
          icon="checkmark"
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <Page>
        <Text style={s.sub}>
          Two devices changed the same file. Share a copy or save it to Files without changing any
          cards. Later edits may have changed the file again.
        </Text>
        <Suspense fallback={<Text style={s.sub}>Reading saved versions…</Text>}>
          <Versions />
        </Suspense>
      </Page>
    </>
  );
}

function Versions() {
  const { page, retry, newest, older } = useAttachmentHistory(attachments.read);
  // All rows share one claim. Two quick presses on different versions
  // must never present two system share sheets over each other.
  const { pending: busy, run } = useButtonAction();
  const [error, setError] = useState<string>();
  function share(cursor: number, digest: string) {
    void run(async (signal) => {
      setError(undefined);
      try {
        const copy = new File(await attachments.export(cursor, digest));
        await withCleanup(
          async () => {
            if (!signal.aborted) await shareAsync(copy.uri);
          },
          () => {
            // The share sheet needs the file through dismissal, even when
            // cancelled. Only this cache copy is disposable.
            if (copy.exists) copy.delete();
          },
        );
      } catch {
        setError("Couldn’t share this copy. Try another device.");
      }
    });
  }
  if (!page) return <Button secondary label="Retry loading saved versions" press={retry} />;
  return (
    <>
      {error && (
        <Text accessibilityRole="alert" style={s.sub}>
          {error}
        </Text>
      )}
      {page.entries.map(({ cursor, name, previous, incoming }) => (
        <View key={cursor} style={[s.panel, s.pad, { gap: 14 }]}>
          <Text accessibilityRole="header" selectable style={s.label}>
            {name}
          </Text>
          <Text style={s.sub}>Change {cursor}</Text>
          {previous ? (
            <Button
              disabled={busy}
              secondary
              label="Share earlier version"
              press={() => share(cursor, previous)}
            />
          ) : (
            <Text style={s.sub}>Earlier version · Deleted</Text>
          )}
          {incoming ? (
            <Button
              disabled={busy}
              secondary
              label="Share later version"
              press={() => share(cursor, incoming)}
            />
          ) : (
            <Text style={s.sub}>Later version · Deleted</Text>
          )}
        </View>
      ))}
      {newest && <Button disabled={busy} secondary label="Newest" press={newest} />}
      {older && <Button disabled={busy} secondary label="Older" press={older} />}
    </>
  );
}
