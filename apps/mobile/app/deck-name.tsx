import { useCollectionWrite } from "../src/use-collection-write";
import { useButtonAction } from "@orbit/react-hooks";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { db, report } from "../src/collection";
import { s } from "../src/ui";

export default function DeckName() {
  const { id, path } = useLocalSearchParams<{ id?: string; path?: string }>();
  const [name, setName] = useState(path ?? "");
  const { pending: busy, run } = useButtonAction();
  const write = useCollectionWrite();
  const disabled = busy || !name.trim() || name.trim().endsWith("::");
  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(() => db.saveDeck(name, id ?? null));
        if (!signal.aborted) router.back();
      } catch (e) {
        report(e);
      }
    });
  }
  return (
    <>
      <Stack.Screen
        options={{
          title: id ? "Rename deck" : path ? "New subdeck" : "New deck",
          gestureEnabled: !busy,
          headerTransparent: false,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="xmark"
          accessibilityLabel="Cancel"
          onPress={() => router.back()}
          disabled={busy}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="checkmark"
          accessibilityLabel="Save deck"
          onPress={save}
          disabled={disabled}
          variant="prominent"
        />
      </Stack.Toolbar>
      <View style={[s.page, { flex: 1, gap: 12, paddingBottom: 12 }]}>
        <TextInput
          accessibilityLabel="Deck name"
          autoFocus
          autoCorrect={false}
          clearButtonMode="while-editing"
          selectTextOnFocus={!!id}
          value={name}
          onChangeText={setName}
          onSubmitEditing={save}
          style={s.field}
          placeholder="Deck name"
          returnKeyType="done"
        />
        <ScrollView>
          <Text style={s.sub}>Use two colons to nest decks, as in Languages::Italian.</Text>
        </ScrollView>
      </View>
    </>
  );
}
