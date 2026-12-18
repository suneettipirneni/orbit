import { type DeckArt, defaultDeckArt, coverGroups } from "@orbit/contracts";
import { CoverPicker } from "../src/cover-picker";
import { defaultTone } from "../src/cover-art";
import { useButtonAction } from "@orbit/react-hooks";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Cover } from "../src/custom-cover";
import { KeyboardAvoidingView, ScrollView, Text, TextInput, View } from "react-native";
import { db, report, flatten, useDeckTree } from "../src/collection";
import { color, s } from "../src/ui";

export default function DeckName() {
  const { id, path, cover } = useLocalSearchParams<{
    id?: string;
    path?: string;
    cover?: string;
  }>();
  const customize = !!id && cover === "1";
  const [name, setName] = useState(path ?? "");
  const { data, error } = useDeckTree();
  const [draft, setDraft] = useState<DeckArt | null>();
  const [created, setCreated] = useState<string>();
  const rows = flatten(data ?? []);
  const deck = rows.find((d) => d.deckId === id);
  const current = deck?.art;
  const title = (customize ? (deck?.path ?? name) : name).trim();
  const parent = rows.filter((d) => d.art && title.startsWith(d.path + "::")).at(-1);
  const selected = draft === undefined ? current : draft;
  const art = selected ?? parent?.art ?? defaultDeckArt(defaultTone(title));
  const { pending: busy, run } = useButtonAction();
  const changed = coverGroups.some(({ field }) => selected?.[field] !== current?.[field]);
  const disabled =
    busy ||
    !data ||
    !!error ||
    (!!id && !deck) ||
    (customize ? !changed : name.split("::").some((part) => !part.trim()));

  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        // Editing artwork alone should never rename the deck. Keep the new
        // ID for a retry if creation succeeds but writing its cover fails.
        const target = customize ? id : (created ?? (await db.saveDeck(name, id ?? null)));
        if (target && changed) {
          if (!id) setCreated(target);
          await db.saveCover(target, JSON.stringify(selected ?? null));
        }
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
          title: customize
            ? "Customize deck"
            : id
              ? "Edit deck"
              : path
                ? "New subdeck"
                : "New deck",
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
          accessibilityLabel={customize ? "Save cover" : id ? "Save deck" : "Create deck"}
          onPress={save}
          disabled={disabled}
          variant="prominent"
        />
      </Stack.Toolbar>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10 }}
        >
          {!customize && (
            <View style={{ gap: 7, paddingHorizontal: 4, paddingTop: 8 }}>
              <Text style={[s.label, { fontSize: 14 }]}>Deck name</Text>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  borderWidth: 1,
                  borderColor: color.line,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                }}
              >
                <Cover name={title} art={art} width={15} />
                <TextInput
                  editable={!busy && !created}
                  accessibilityLabel="Deck name"
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                  selectTextOnFocus={!!id}
                  value={name}
                  onChangeText={setName}
                  style={[s.body, { flex: 1, minHeight: 44 }]}
                  placeholder="Deck name"
                  returnKeyType="done"
                  maxLength={256}
                />
              </View>
              <Text style={[s.sub, { fontSize: 13 }]}>Use :: to create a subdeck.</Text>
            </View>
          )}
          {error ? <Text style={s.sub}>{error}</Text> : null}
          <CoverPicker
            name={title || "New deck"}
            art={art}
            change={setDraft}
            resettable={!!selected}
            disabled={busy}
            customize={customize}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}
