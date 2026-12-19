import { coverAt, deckIndex } from "../src/deck-index";
import { type DeckArt, defaultDeckArt, coverGroups } from "@orbit/contracts";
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
import { Cover } from "../src/custom-cover";
import { KeyboardAvoidingView, ScrollView, Text, TextInput, View } from "react-native";
import { study, report } from "../src/collection";
import { s } from "../src/ui";

export default function DeckName() {
  const { id, path, cover } = useLocalSearchParams<{
    id?: string;
    path?: string;
    cover?: string;
  }>();
  const customize = !!id && cover === "1";
  const [name, setName] = useState(path ?? "");
  const [expected, setExpected] = useState(id ? path : undefined);
  const { data, error } = useLibrary();
  const [draft, setDraft] = useState<DeckArt | null>();
  const [created, setCreated] = useState<string>();
  const index = data && deckIndex(data.decks);
  const deck = id && index ? index.byId.get(id) : undefined;
  const current = deck?.art;
  const title = (customize ? (deck?.path ?? name) : name).trim();
  const parent =
    data && title.includes("::")
      ? coverAt(data.decks, title.slice(0, title.lastIndexOf("::")))
      : undefined;
  const selected = draft === undefined ? current : draft;
  const art = selected ?? parent ?? defaultDeckArt(defaultTone(title));
  const [saved, compare] = useState<string>();
  const { pending: busy, run } = useButtonAction();
  const write = useCollectionWrite();
  const edit = useEditCommand();
  const changed = coverGroups.some(({ field }) => selected?.[field] !== current?.[field]);
  const disabled =
    busy ||
    saved !== undefined ||
    !data ||
    !!error ||
    (!!id && !deck) ||
    (customize ? !changed : name.split("::").some((part) => !part.trim()));

  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(async () => {
          // The cover-only wizard never renames the deck, even if the
          // name changed on another device while the sheet was open.
          if (customize) {
            await study.saveCover(id, draft ?? null);
            return;
          }
          const result =
            created ??
            (await submitDeck(
              id && expected != null
                ? edit(
                    JSON.stringify([id, expected, name]),
                    (ticket) => study.submitDeck(name, id, expected, ticket),
                    (ticket) => study.deckSaved(ticket, name, id, expected),
                  )
                : study.submitDeck(name, id ?? null, expected ?? null, null),
            ));
          // If saving the artwork fails, retry against the new ID instead
          // of creating a second deck. An untouched cover is never written.
          const target = id ?? result;
          if (target && changed && draft !== undefined) {
            if (!id) setCreated(target);
            await study.saveCover(target, draft);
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
          title: customize
            ? "Customize deck"
            : id
              ? "Edit deck"
              : path?.includes("::")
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
                  style={[s.field, { flex: 1 }]}
                  placeholder="Deck name"
                  returnKeyType="done"
                  maxLength={256}
                />
              </View>
              <Text style={[s.sub, { fontSize: 13 }]}>Use :: to create a subdeck.</Text>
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
