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
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { db, study, report, flatten } from "../src/collection";
import { color, s } from "../src/ui";

export default function DeckName() {
  const { id, path, cover } = useLocalSearchParams<{
    id?: string;
    path?: string;
    cover?: string;
  }>();
  const customize = !!id && cover === "1";
  const [name, setName] = useState(path ?? "");
  const [expected, setExpected] = useState(id ? path : undefined);
  const { data } = useLibrary();
  const [draft, setDraft] = useState<DeckArt | null>();
  const [created, setCreated] = useState<string>();
  const rows = flatten(data?.decks ?? []);
  const deck = rows.find((d) => d.deckId === id);
  const current = deck?.art;
  const title = (customize ? (deck?.path ?? name) : name).trim();
  const parent = rows.filter((d) => d.art && title.startsWith(d.path + "::")).at(-1);
  const selected = draft === undefined ? current : draft;
  const art = selected ?? parent?.art ?? defaultDeckArt(defaultTone(title));
  const [saved, compare] = useState<string>();
  const { pending: busy, run } = useButtonAction();
  const write = useCollectionWrite();
  const edit = useEditCommand();
  const changed = coverGroups.some(({ field }) => selected?.[field] !== current?.[field]);
  const disabled =
    (customize && (!deck || !changed)) ||
    busy ||
    saved !== undefined ||
    !name.trim() ||
    name.trim().endsWith("::");
  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(async () => {
          // The cover-only wizard never renames the deck, even if the
          // name changed on another device while the sheet was open.
          if (customize) {
            await db.saveCover(id, JSON.stringify(draft));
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
  const cancel = (
    <Pressable
      accessibilityRole="button"
      hitSlop={6}
      disabled={busy}
      onPress={() => router.back()}
      style={{ padding: 12 }}
    >
      <Text style={[s.body, { fontSize: 16 }]}>Cancel</Text>
    </Pressable>
  );
  const submit = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={save}
      disabled={disabled}
      style={{
        paddingHorizontal: 18,
        paddingVertical: 11,
        borderRadius: 22,
        backgroundColor: color.action,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: "600", color: "white" }}>
        {busy ? "Saving…" : id ? "Save" : "Create deck"}
      </Text>
    </Pressable>
  );
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !busy }} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View
          style={{
            width: "100%",
            maxWidth: 460,
            flex: 1,
            alignSelf: "center",
            paddingTop: 18,
            paddingBottom: 14,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: customize ? 8 : 18,
              justifyContent: "space-between",
              minHeight: 44,
            }}
          >
            {customize && cancel}
            <Text accessibilityRole="header" style={s.heading}>
              {customize
                ? "Customize deck"
                : id
                  ? "Edit deck"
                  : path?.includes("::")
                    ? "New subdeck"
                    : "New deck"}
            </Text>
            {customize ? (
              submit
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={12}
                disabled={busy}
                onPress={() => router.back()}
              >
                <Text style={[s.title, { fontWeight: "400", color: color.muted }]}>×</Text>
              </Pressable>
            )}
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 10 }}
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
            <CoverPicker
              name={title || "New deck"}
              art={art}
              change={setDraft}
              resettable={!!selected}
              disabled={busy}
              customize={customize}
            />
          </ScrollView>
          {!customize && (
            <View
              style={[
                s.row,
                {
                  justifyContent: "flex-end",
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderTopWidth: 1,
                  borderTopColor: color.line,
                },
              ]}
            >
              {cancel}
              {submit}
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </>
  );
}
