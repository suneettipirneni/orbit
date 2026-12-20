import { describeConflict, useConflicts } from "@orbit/study-sync/react";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";
import { Page, Button, s } from "../src/ui";

export function Conflicts() {
  const { card } = useLocalSearchParams<{ card?: string }>();
  const { data, error, refresh, pending, decide, newest, older } = useConflicts(card);
  return (
    <>
      <Stack.Screen options={{ title: card ? "Compare answers" : "Compare changes" }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel="Done"
          icon="checkmark"
          disabled={pending}
          onPress={() => router.back()}
        />
      </Stack.Toolbar>
      <Page>
        <Text style={s.sub}>
          Choose which version to use on your devices. The original alternatives stay archived.
        </Text>
        {error && (
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="alert" style={s.body}>
              {error}
            </Text>
            <Button secondary label="Refresh" press={refresh} />
          </View>
        )}
        {!data && !error && <Text style={s.sub}>Reading saved changes…</Text>}
        {data && !data.entries.length && (
          <Text accessibilityLiveRegion="polite" style={s.body}>
            {data.total ? "No older changes." : "All changes reviewed."}
          </Text>
        )}
        {data?.entries.map((entry) => {
          const { title, fields, explanation, sample } = describeConflict(entry);
          return (
            <View key={entry.id} style={[s.panel, s.pad, { gap: 14 }]}>
              <Text accessibilityRole="header" style={s.label}>
                {title}
              </Text>
              {sample ? (
                <Text selectable style={s.body}>
                  {sample}
                </Text>
              ) : (
                !fields.length && (
                  <Text style={s.sub}>Changed items · {entry.tables.join(", ")}</Text>
                )
              )}
              {fields.map((field, index) => (
                <View key={index} style={{ gap: 6 }}>
                  <Text style={s.label}>{field.name}</Text>
                  {field.base !== null && (
                    <Text selectable style={s.sub}>
                      Original · {field.base}
                    </Text>
                  )}
                  <Text style={s.sub}>Current</Text>
                  <Text selectable style={s.body}>
                    {field.current ?? "Removed"}
                  </Text>
                  <View style={s.line} />
                  <Text style={s.sub}>Retained</Text>
                  <Text selectable style={s.body}>
                    {field.retained ?? "Removed"}
                  </Text>
                </View>
              ))}
              <Text style={s.sub}>{explanation}</Text>
              <Button disabled={pending} label="Keep current" press={() => decide(entry, "keep")} />
              {entry.canRestore && (
                <Button
                  secondary
                  disabled={pending}
                  label="Restore retained"
                  press={() => decide(entry, "restore")}
                />
              )}
            </View>
          );
        })}
        {newest && <Button secondary label="Newest" press={newest} />}
        {older && <Button secondary label="Older changes" press={older} />}
      </Page>
    </>
  );
}

export default Conflicts;
