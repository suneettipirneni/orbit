import { deckIndex } from "../src/deck-index";
import { DeckMark } from "../src/deck-mark";
import { FieldRecovery } from "../src/field-recovery";
import { DraftComparison } from "../src/draft-comparison";
import { NoteChanged, submitNote, withSavedValue, type Difference } from "@orbit/study-sync/editor";
import { useEditCommand } from "../src/use-edit-command";
import { useCollectionWrite } from "../src/use-collection-write";
import { useButtonAction, useAsyncRead, type ReadResult } from "@orbit/react-hooks";
import { Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Suspense, use, useRef, useState } from "react";
import { Alert, Text, TextInput, View, useWindowDimensions } from "react-native";
import { study, deckTree, report, type Detail, type Draft } from "../src/collection";
import { Icon, Page, LoadError, Skeleton, color, s } from "../src/ui";

export function Editor() {
  const { card, deck } = useLocalSearchParams<{ card?: string; deck?: string }>();
  const { source } = useAsyncRead(prepare, card);
  return (
    <Suspense fallback={<EditorLoading />}>
      <EditorContent key={card ?? deck} source={source} card={card} deck={deck} />
    </Suspense>
  );
}
async function prepare(card?: string) {
  if (card) {
    const detail: Detail = await study.detail(card);
    return { currentDeck: detail.deck, draft: detail.draft, choices: [] };
  }
  return {
    currentDeck: "",
    draft: undefined,
    choices: deckIndex(await deckTree()).rows.filter((d) => !d.filtered),
  };
}
type EditorData = Awaited<ReturnType<typeof prepare>>;
interface EditorContentProps {
  /** Read started by the owner for this view. */
  source: Promise<ReadResult<EditorData>>;
  /** Card being displayed or edited. */
  card?: string;
  /** Deck name or path in the collection. */
  deck?: string;
}

export function EditorContent({ source, card, deck }: EditorContentProps) {
  const result = use(source);
  if (result.error !== undefined)
    return (
      <>
        <Stack.Screen options={{ title: card ? "Edit note" : "Add note" }} />
        <LoadError error={result.error} />
      </>
    );
  return <NoteForm data={result.data} card={card} deck={deck} />;
}
interface NoteFormProps {
  /** Snapshot used to render the note form. */
  data: EditorData;
  /** Card being displayed or edited. */
  card?: string;
  /** Deck name or path in the collection. */
  deck?: string;
}

export function NoteForm({ data, card, deck }: NoteFormProps) {
  const { choices, currentDeck } = data;
  const [draft, set] = useState<Draft>(
    () =>
      data.draft ?? {
        deckID: choices.find((d) => d.deckId === deck)?.deckId ?? choices[0]?.deckId ?? "1",
        labels: ["Front", "Back"],
        fields: ["", ""],
        tags: "",
      },
  );
  const base = useRef(draft);
  const { fontScale } = useWindowDimensions();
  const [focused, focus] = useState(-1);
  const write = useCollectionWrite();
  const edit = useEditCommand();
  const [dirty, mark] = useState(false);
  const [differences, compare] = useState<Difference[]>([]);
  function comparison(label: string, index?: number) {
    const difference = differences.find((item) => item.index === index);
    if (!difference) return null;
    return (
      <DraftComparison
        label={label}
        saved={difference.saved}
        choose={(useSaved) => {
          if (useSaved) set((current) => withSavedValue(current, difference));
          compare((remaining) => remaining.filter((item) => item !== difference));
        }}
      />
    );
  }
  const { pending: saving, run } = useButtonAction();
  const [recovering, setRecovering] = useState(false);
  const busy = saving || recovering;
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
  function save() {
    if (disabled) return;
    run(async (signal) => {
      try {
        await write(() =>
          submitNote(
            base.current,
            draft,
            async (pending) => {
              const input = JSON.stringify(pending);
              return pending.id
                ? edit(
                    input,
                    (ticket) => study.submitNote(input, ticket),
                    (ticket) => study.noteSaved(ticket, input),
                  )
                : study.submitNote(input, null);
            },
            (current, pending) => {
              base.current = current;
              if (!signal.aborted) set(pending);
            },
          ),
        );
        if (!signal.aborted) router.back();
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof NoteChanged) {
          // This draft already includes incoming edits to untouched fields.
          // The competing values stay beside the inputs until each is resolved.
          compare(e.comparison.differences);
          Alert.alert(
            "Note changed",
            "Your edits are still here. Choose a version for each highlighted field, then save again.",
          );
        } else report(e);
      }
    });
  }
  const disabled =
    busy || differences.length > 0 || !draft.fields[0].trim() || (!card && !draft.fields[1].trim());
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
      <Page editing>
        <View style={[s.panel, s.item, { paddingVertical: 6, gap: 9 }]}>
          <Icon name="square.stack.3d.up.fill" size={17} tint={color.accent} />
          <Text style={[s.sub, { fontWeight: "500", color: color.text }]}>Deck</Text>
          {card ? (
            <View style={[s.row, { flex: 1, justifyContent: "flex-end", gap: 7 }]}>
              <DeckMark name={currentDeck ?? ""} width={19} />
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
        <View style={{ gap: 14, flexDirection: "row", flexWrap: "wrap" }}>
          {draft.fields.map((value, i) => (
            <View
              key={draft.labels[i]}
              style={[
                s.panel,
                {
                  flexGrow: 1,
                  flexBasis: draft.fields.length === 2 && fontScale <= 1.2 ? 264 : "100%",
                  padding: 15,
                  gap: 10,
                  borderWidth: 1,
                  borderColor: focused === i ? color.accent : color.line,
                },
              ]}
            >
              <View style={s.between}>
                <View style={[s.row, { gap: 8, flexShrink: 1 }]}>
                  <View
                    style={{
                      backgroundColor: i === 0 ? color.selected : color.raised,
                      padding: 5,
                      borderRadius: 7,
                    }}
                  >
                    <Icon
                      name={i === 0 ? "rectangle.portrait.on.rectangle.portrait" : "text.alignleft"}
                      size={15}
                      tint={i === 0 ? color.accent : color.green}
                    />
                  </View>
                  <Text style={[s.sub, { color: color.text, fontWeight: "600", flexShrink: 1 }]}>
                    {draft.labels[i]}
                  </Text>
                </View>
                {card && /<[a-z]/i.test(value) && <Text style={s.caption}>HTML</Text>}
              </View>
              <View style={s.line} />
              <TextInput
                selectionColor={color.accent}
                editable={!busy}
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
              {card && /<(?:img|audio|video|source|object)\b|\[sound:/i.test(value) && (
                <FieldRecovery
                  html={value}
                  disabled={busy || differences.length > 0}
                  busy={setRecovering}
                  change={(html) => {
                    mark(true);
                    set((current) => ({
                      ...current,
                      fields: current.fields.map((field, j) => (i === j ? html : field)),
                    }));
                  }}
                />
              )}
              {comparison(draft.labels[i], i)}
            </View>
          ))}
        </View>
        <View style={[s.panel, { padding: 15, gap: 8 }]}>
          <View style={[s.row, { gap: 7 }]}>
            <Icon name="tag.fill" size={15} tint={color.violet} />
            <Text style={[s.sub, { fontWeight: "500", color: color.text }]}>Tags</Text>
          </View>
          <TextInput
            editable={!busy}
            accessibilityLabel="Tags"
            returnKeyType="done"
            clearButtonMode="while-editing"
            style={[s.body, { padding: 0, minHeight: 32 }]}
            placeholder="Separate tags with spaces"
            autoCapitalize="none"
            autoCorrect={false}
            value={draft.tags}
            onChangeText={(tags) => {
              mark(true);
              set({ ...draft, tags });
            }}
          />
          {comparison("Tags")}
        </View>
      </Page>
    </>
  );
}

export function EditorLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading editor"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="40%" height={18} />
      <Skeleton width="100%" height={44} />
      <Skeleton width="18%" height={14} />
      <Skeleton width="100%" height={106} />
      <Skeleton width="18%" height={14} />
      <Skeleton width="100%" height={106} />
    </View>
  );
}

export default Editor;
