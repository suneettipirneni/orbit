import { type DeckArt, defaultDeckArt } from "@orbit/contracts";
import { CoverPicker } from "../src/cover-picker";
import { defaultTone } from "../src/cover-art";
import { useLibrary } from "../src/use-library";
import { DraftComparison } from "../src/draft-comparison";
import { DeckChanged, submitDeck } from "../src/editor-save";
import { useEditCommand } from "../src/use-edit-command";
import { useCollectionWrite } from "../src/use-collection-write";
import { useButtonAction } from "@orbit/react-hooks";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { db, report, flatten } from "../src/collection";
import { s } from "../src/ui";

export default function DeckName() {
  const { id, path } = useLocalSearchParams<{ id?: string; path?: string }>();
  const [name, setName] = useState(path ?? "");
  const [expected, setExpected] = useState(id ? path : undefined);
  const { data } = useLibrary();
  const [draft, setDraft] = useState<DeckArt | null>();
  const [created, setCreated] = useState<string>();
  const rows = flatten(data?.decks ?? []);
  const current = rows.find((d) => d.deckId === id)?.art;
  const title = name.trim();
  const parent = rows.filter((d) => d.art && title.startsWith(d.path + "::")).at(-1);
  const selected = draft === undefined ? current : draft;
  const art = selected ?? parent?.art ?? defaultDeckArt(defaultTone(title));
  const [saved, compare] = useState<string>();
  const { pending: busy, run } = useButtonAction();
  const write = useCollectionWrite();
  const edit = useEditCommand();
  const disabled = busy || saved !== undefined || !name.trim() || name.trim().endsWith("::");
  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(async () => {
          const result =
            created ??
            (await submitDeck(
              id && expected != null
                ? edit(
                    JSON.stringify([id, expected, name]),
                    (ticket) => db.submitDeck(name, id, expected, ticket),
                    (ticket) => db.deckSaved(ticket, name, id, expected),
                  )
                : db.submitDeck(name, id ?? null, expected ?? null, null),
            ));
          // If saving the artwork fails, retry against the new ID instead
          // of creating a second deck. An untouched cover is never written.
          const target = id ?? result;
          if (target && draft !== undefined) {
            if (!id) setCreated(target);
            await db.saveCover(target, JSON.stringify(draft));
          }
        });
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
          title: id ? "Edit deck" : path?.includes("::") ? "New subdeck" : "New deck",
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
          editable={!busy && !created}
          accessibilityLabel="Deck name"
          autoFocus={!id}
          autoCorrect={false}
          clearButtonMode="while-editing"
          selectTextOnFocus={!!id}
          value={name}
          onChangeText={setName}
          style={s.field}
          placeholder="Deck name"
          returnKeyType="done"
        />
        <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="never"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ gap: 14, paddingBottom: 36 }}
        >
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
          <CoverPicker
            name={title || "New deck"}
            art={art}
            change={setDraft}
            resettable={!!selected}
            disabled={busy}
          />
        </ScrollView>
      </View>
    </>
  );
}
