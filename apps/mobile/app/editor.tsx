import { Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { db, flatten, library, message, report, type Detail, type Draft } from "../src/collection";
import { Cover } from "../src/artwork";
import { Icon, Page, Pending, color, s } from "../src/ui";

export default function Editor() {
  const { card, deck } = useLocalSearchParams<{ card?: string; deck?: string }>();
  const [draft, set] = useState<Draft>();
  const [choices, setChoices] = useState<ReturnType<typeof flatten>>([]);

  const [focused, focus] = useState(-1);
  const [currentDeck, showDeck] = useState("");
  const [dirty, mark] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    async function prepare() {
      if (card) {
        const detail: Detail = JSON.parse(await db.detail(card));
        showDeck(detail.deck);
        set(detail.draft);
      } else {
        const decks = flatten((await library()).decks).filter((d) => !d.filtered);
        setChoices(decks);
        set({
          deckID: decks.find((d) => d.deckId === deck)?.deckId ?? decks[0]?.deckId ?? "1",
          labels: ["Front", "Back"],
          fields: ["", ""],
          tags: "",
        });
      }
    }
    void prepare().catch((e) => fail(message(e)));
  }, [card, deck]);
  function cancel() {
    if (!dirty) {
      router.back();
      return;
    }
    Alert.alert("Discard changes?", undefined, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => router.back() },
    ]);
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      await db.saveNote(JSON.stringify(draft));
      router.back();
    } catch (e) {
      report(e);
      setBusy(false);
    }
  }
  const disabled = busy || !draft?.fields[0].trim() || (!card && !draft.fields[1].trim());
  return (
    <>
      <Stack.Screen
        options={{
          title: card ? "Edit note" : "Add note",
          gestureEnabled: !dirty && !busy,
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="xmark"
          accessibilityLabel="Cancel"
          onPress={cancel}
          disabled={busy}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="checkmark"
          accessibilityLabel="Save note"
          onPress={save}
          disabled={disabled}
          variant="prominent"
        />
      </Stack.Toolbar>
      {!draft ? (
        <Pending error={error} />
      ) : (
        <Page editing>
          <View style={[s.row, { gap: 9 }]}>
            <Icon name="square.stack.3d.up" size={16} tint={color.muted} />
            <Text style={s.sub}>Deck</Text>
            {card ? (
              <View style={[s.row, { flex: 1, justifyContent: "flex-end", gap: 7 }]}>
                <Cover name={currentDeck ?? ""} width={19} />
                <Text style={[s.label, { fontSize: 16, flexShrink: 1 }]}>
                  {currentDeck?.replaceAll("::", " › ")}
                </Text>
              </View>
            ) : (
              <Host style={{ flex: 1, minHeight: 44 }} alignment="trailing">
                <Picker
                  label="Deck"
                  selection={draft.deckID}
                  onSelectionChange={(deckID) => {
                    mark(true);
                    set({ ...draft, deckID });
                  }}
                  modifiers={[pickerStyle("menu")]}
                >
                  {choices.map((d) => (
                    <Option key={d.deckId} modifiers={[tag(d.deckId)]}>
                      {d.path}
                    </Option>
                  ))}
                </Picker>
              </Host>
            )}
          </View>
          <View style={{ gap: 14 }}>
            {draft.fields.map((value, i) => (
              <View
                key={draft.labels[i]}
                style={[
                  s.panel,
                  {
                    padding: 15,
                    gap: 10,
                    borderWidth: 1,
                    borderColor: focused === i ? color.blue : color.line,
                  },
                ]}
              >
                <View style={s.between}>
                  <Text style={[s.caption, { color: i === 0 ? color.blue : color.green }]}>
                    {draft.labels[i]}
                  </Text>
                  {card && /<[a-z]/i.test(value) && <Text style={s.caption}>HTML</Text>}
                </View>
                <TextInput
                  accessibilityLabel={draft.labels[i]}
                  multiline
                  autoFocus={i === 0 && !card}
                  onFocus={() => focus(i)}
                  onBlur={() => focus(-1)}
                  scrollEnabled={false}
                  style={[s.body, { padding: 0, minHeight: 90, textAlignVertical: "top" }]}
                  value={value}
                  placeholder={card ? draft.labels[i] : i ? "Answer" : "Question"}
                  placeholderTextColor={color.muted}
                  onChangeText={(v) => {
                    mark(true);
                    set({ ...draft, fields: draft.fields.map((f, j) => (i === j ? v : f)) });
                  }}
                />
              </View>
            ))}
          </View>
          <View style={{ gap: 8 }}>
            <View style={[s.row, { gap: 7 }]}>
              <Icon name="tag" size={15} tint={color.muted} />
              <Text style={s.sub}>Tags</Text>
            </View>
            <TextInput
              accessibilityLabel="Tags"
              returnKeyType="done"
              clearButtonMode="while-editing"
              style={s.field}
              placeholder="Separate tags with spaces"
              autoCapitalize="none"
              autoCorrect={false}
              value={draft.tags}
              onChangeText={(tags) => {
                mark(true);
                set({ ...draft, tags });
              }}
            />
          </View>
        </Page>
      )}
    </>
  );
}
