import { DraftComparison } from "../src/draft-comparison";
import { DeckChanged, submitDeck } from "../src/editor-save";
import { useEditCommand } from "../src/use-edit-command";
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
  const [expected, setExpected] = useState(id ? path : undefined);
  const [saved, compare] = useState<string>();
  const { pending: busy, run } = useButtonAction();
  const write = useCollectionWrite();
  const edit = useEditCommand();
  const disabled = busy || saved !== undefined || !name.trim() || name.trim().endsWith("::");
  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(() =>
          submitDeck(
            id && expected != null
              ? edit(
                  JSON.stringify([id, expected, name]),
                  (ticket) => db.submitDeck(name, id, expected, ticket),
                  (ticket) => db.deckSaved(ticket, name, id, expected),
                )
              : db.submitDeck(name, id ?? null, expected ?? null, null),
          ),
        );
        if (!signal.aborted) router.back();
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof DeckChanged) compare(e.saved);
        else report(e);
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
          editable={!busy}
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
          {saved !== undefined && (
            <DraftComparison
              label="Deck name"
              saved={saved}
              choose={(useSaved) => {
                if (useSaved) setName(saved);
                setExpected(saved);
                compare(undefined);
              }}
            />
          )}
          <Text style={s.sub}>Use two colons to nest decks, as in Languages::Italian.</Text>
        </ScrollView>
      </View>
    </>
  );
}
