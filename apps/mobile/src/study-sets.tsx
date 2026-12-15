import { useCollectionWrite } from "./use-collection-write";
import { useState } from "react";
import { useStudyShelf, withMembers, type StudySet } from "./use-study-shelf";
import { Alert, FlatList, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { File, Paths } from "expo-file-system";
import { getDocumentAsync } from "expo-document-picker";
import { shareAsync } from "expo-sharing";
import {
  cardKey,
  parsePatch,
  patchExtension,
  patchBytes,
  reference,
  writePatch,
  type CardRef,
  type PatchCard,
} from "@orbit/contracts/study-sets";
import { db, report, cards } from "./collection";
import { Button, color, Icon, s } from "./ui";
import { TimeMachine, type HistoricalChange } from "./time-machine";
import { OrbitPlanet } from "./artwork";
import { Row } from "./browser-row";

type LocalCard = { id: string; ref: CardRef; deck: string; title: string; suspended: boolean };
type Entry = { ref: CardRef; card?: LocalCard; status: string; target?: boolean };
type Review = { set: StudySet; rows: Entry[]; incoming: boolean; selection: boolean };
const recent = "Unsuspended today";

async function readCards(ids: string[], refs: CardRef[]): Promise<LocalCard[]> {
  return JSON.parse(await db.studyCards(ids, JSON.stringify(refs)));
}
async function resolve(set: StudySet, patch?: PatchCard[]): Promise<Review> {
  const found = new Map<string, LocalCard | null>();
  for (const card of await readCards([], set.refs)) {
    const key = cardKey(card.ref);
    found.set(key, found.has(key) ? null : card);
  }
  const rows = set.refs.flatMap((ref, i) => {
    const card = found.get(cardKey(ref));
    if (!card) return [{ ref, status: card === null ? "Multiple matches" : "Missing" }] as Entry[];
    const target = patch?.[i].suspended;
    return [
      {
        ref,
        card,
        target,
        status:
          target === undefined
            ? card.suspended
              ? "Suspended"
              : "Active"
            : target === card.suspended
              ? "Already matches"
              : target
                ? "Suspend"
                : "Unsuspend",
      },
    ];
  });
  return { set, rows, incoming: !!patch, selection: false };
}
function Link({ label, press, danger }: { label: string; press: () => void; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={press}
      style={{ minHeight: 44, justifyContent: "center" }}
    >
      <Text style={[s.label, { color: danger ? color.red : color.blue }]}>{label}</Text>
    </Pressable>
  );
}
export function StudySets({
  selected,
  toggle,
  finish,
  refresh,
  browse,
}: {
  selected?: Set<string>;
  toggle: () => void;
  finish: () => void;
  refresh: () => void;
  browse: (ids: string[]) => void;
}) {
  const write = useCollectionWrite();
  const [history, timeline] = useState<{ events: HistoricalChange[]; sets: StudySet[] }>();
  const { shelf, deleted, refresh: readShelf, closeShelf, restore, update } = useStudyShelf();
  const [review, set] = useState<Review>();
  const [chosen, check] = useState(new Set<string>());
  const [name, rename] = useState("");
  const [busy, wait] = useState(false);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    wait(true);
    try {
      await work();
    } catch (e) {
      report(e);
    } finally {
      wait(false);
    }
  }
  async function explore() {
    const events: HistoricalChange[] = JSON.parse(await db.timeMachine());
    const refs = [...new Map(events.map((e) => [cardKey(e.ref), e.ref])).values()];
    const current = new Map((await readCards([], refs)).map((c) => [cardKey(c.ref), c]));
    // Only the history filter needs all memberships at once.
    const sets: StudySet[] = JSON.parse(await db.studySets(true));
    timeline({
      sets: sets.slice(1).filter((item) => !item.deletedAt),
      events: events.map((e) => {
        const card = current.get(cardKey(e.ref));
        return { ...e, id: card?.id, title: card?.title, deck: card?.deck.replaceAll("::", " › ") };
      }),
    });
  }
  function close() {
    timeline(undefined);
    set(undefined);
    closeShelf();
  }
  function present(result: Review) {
    set(result);
    rename(result.set.name);
    check(
      new Set(
        result.rows.flatMap((r) =>
          r.card && (!result.incoming || (r.target === false && r.card.suspended))
            ? [r.card.id]
            : [],
        ),
      ),
    );
  }
  async function open() {
    if (selected?.size) {
      const items = await readCards([...selected], []);
      if (items.length !== selected.size) throw Error("Some cards are no longer available.");
      present({
        set: { name: "", refs: items.map((c) => c.ref) },
        selection: true,
        incoming: false,
        rows: items.map((card) => ({
          ref: card.ref,
          card,
          status: card.suspended ? "Suspended" : "Active",
        })),
      });
    }
    await readShelf();
  }
  async function pick() {
    const result = await getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return;
    const asset = result.assets[0],
      file = new File(asset.uri);
    try {
      if (!patchExtension.test(asset.name) || file.size > patchBytes)
        throw Error("Choose an .ankipatch file up to 10 MB.");
      const patch = parsePatch(await file.text());
      present(
        await resolve(
          { name: asset.name.replace(patchExtension, ""), refs: patch.map(reference) },
          patch,
        ),
      );
    } finally {
      if (file.exists) file.delete();
    }
  }
  const selectedCards =
    review?.rows.flatMap((r) => (r.card && chosen.has(r.card.id) ? [r.card] : [])) ?? [];
  const list = selectedCards.map((c) => c.ref);
  async function save(title: string, remove = false, all = false) {
    if (!review) return;
    const refs = all ? [] : review.incoming ? review.set.refs : list;
    if (!all && !refs.length) return;
    const expected = remove ? review.set.id : shelf?.find((item) => item.name === title.trim())?.id;
    await update(title, refs, remove, expected);
    close();
    finish();
  }
  async function share(exact: boolean) {
    const stem = (name.trim() || "Selected cards").replace(/[\\/:*?"<>|]/g, "_");
    const file = new File(Paths.cache, stem + ".ankipatch");
    file.write(
      writePatch(
        selectedCards.map((c) => ({ ...c.ref, suspended: c.suspended })),
        exact,
      ),
    );
    try {
      await shareAsync(file.uri);
    } finally {
      if (file.exists) file.delete();
    }
  }
  const changes =
    review?.rows.flatMap((r) =>
      r.card && chosen.has(r.card.id) && r.target !== undefined && r.target !== r.card.suspended
        ? [{ card: r.card, suspend: r.target }]
        : [],
    ) ?? [];
  async function apply(incoming: boolean, suspend = false) {
    const pending = incoming
      ? changes
      : selectedCards.filter((c) => c.suspended !== suspend).map((card) => ({ card, suspend }));
    if (!pending.length) return;
    const step = await write(() => db.changeStudyCards(JSON.stringify(pending), incoming));
    close();
    finish();
    refresh();
    Alert.alert("Updated " + cards(pending.length), "", [
      {
        text: "Undo",
        onPress: () =>
          void run(async () => {
            await write(() => db.undoStudyChanges(step));
            refresh();
          }),
      },
      { text: "Done" },
    ]);
  }
  return (
    <>
      <View style={s.between}>
        <Link
          label={selected?.size ? cards(selected.size) + " selected" : "Study sets"}
          press={() => void run(open)}
        />
        <Link label={selected ? "Done" : "Select"} press={toggle} />
      </View>
      <Modal
        visible={!!shelf}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={close}
      >
        <SafeAreaView style={s.screen} edges={["bottom", "left", "right"]}>
          <View style={[s.between, { paddingHorizontal: 20, paddingTop: 12 }]}>
            <Text style={[s.heading, { flexShrink: 1 }]}>
              {history
                ? "Time Machine"
                : review
                  ? review.incoming
                    ? "Review study set"
                    : review.selection
                      ? "Selected cards"
                      : "Study set"
                  : "Study sets"}
            </Text>
            <Link label="Close" press={close} />
          </View>
          {history ? (
            <TimeMachine
              events={history.events}
              sets={history.sets}
              clear={() =>
                void run(async () => {
                  await db.clearTimeMachine();
                  timeline(undefined);
                  await readShelf();
                })
              }
              review={(refs) =>
                void run(async () => {
                  const result = await resolve({ name: "", refs });
                  timeline(undefined);
                  present({ ...result, selection: true });
                })
              }
            />
          ) : review ? (
            <FlatList
              data={review.rows}
              keyExtractor={(r) => cardKey(r.ref)}
              contentContainerStyle={[s.page, { gap: 0 }]}
              keyboardShouldPersistTaps="handled"
              ListHeaderComponent={
                <View style={{ gap: 12, marginBottom: 16 }}>
                  <TextInput
                    style={s.field}
                    value={name}
                    onChangeText={rename}
                    placeholder="Set name"
                    placeholderTextColor={color.muted}
                    accessibilityLabel="Set name"
                    maxLength={180}
                  />
                  <Text style={s.sub}>
                    {cards(review.rows.length)} · {chosen.size} selected
                  </Text>
                  {review.incoming ? (
                    <>
                      <Text style={s.sub}>
                        Save the full set without changing your cards, or apply the selected
                        changes.
                      </Text>
                      <Button
                        label={
                          changes.some((c) => c.suspend)
                            ? "Apply " +
                              changes.length +
                              " changes · " +
                              changes.filter((c) => c.suspend).length +
                              " to suspend"
                            : "Unsuspend " + changes.length
                        }
                        disabled={!changes.length || busy}
                        action={() => run(() => apply(true))}
                      />
                      <Button
                        label="Save set"
                        secondary
                        disabled={busy || !name.trim()}
                        action={() => run(() => save(name))}
                      />
                    </>
                  ) : (
                    <>
                      <Button
                        label={"Browse " + cards(chosen.size)}
                        disabled={busy || !chosen.size}
                        action={() =>
                          run(async () => {
                            close();
                            finish();
                            browse([...chosen]);
                          })
                        }
                      />
                      <View style={s.between}>
                        <Link label="Share for study" press={() => void run(() => share(false))} />
                        <Link label="Export states" press={() => void run(() => share(true))} />
                      </View>
                      <Text style={s.caption}>
                        Share for study suggests unsuspending selected cards. Export states also
                        includes suspensions.
                      </Text>
                      <View style={s.between}>
                        {selectedCards.some((c) => c.suspended) && (
                          <Link label="Unsuspend" press={() => void run(() => apply(false))} />
                        )}
                        {selectedCards.some((c) => !c.suspended) && (
                          <Link
                            label="Suspend"
                            danger
                            press={() => void run(() => apply(false, true))}
                          />
                        )}
                      </View>
                      {review.selection || name !== review.set.name ? (
                        <Button
                          label="Save set"
                          disabled={!chosen.size || busy || !name.trim()}
                          secondary
                          action={() => run(() => save(name))}
                        />
                      ) : null}
                      {review.selection &&
                        shelf
                          ?.slice(1)
                          .map((item) => (
                            <Link
                              key={item.id ?? item.name}
                              label={"Add to " + item.name}
                              press={() => void run(() => save(item.name))}
                            />
                          ))}
                      {!review.selection && review.set.name !== recent && (
                        <View style={s.between}>
                          <Link
                            label="Remove selected"
                            press={() => void run(() => save(review.set.name, true))}
                          />
                          <Link
                            label="Delete set"
                            danger
                            press={() =>
                              Alert.alert(
                                "Delete this set?",
                                "Your cards will stay in their decks.",
                                [
                                  { text: "Cancel" },
                                  {
                                    text: "Delete",
                                    style: "destructive",
                                    onPress: () =>
                                      void run(() => save(review.set.name, true, true)),
                                  },
                                ],
                              )
                            }
                          />
                        </View>
                      )}
                    </>
                  )}
                </View>
              }
              renderItem={({ item }) => {
                const card = item.card;
                const disabled = !card || (review.incoming && card.suspended === item.target);
                return (
                  <Row
                    item={{
                      id: card?.id ?? "",
                      deck: card?.deck.replaceAll("::", " › ") ?? "Unavailable",
                      title: card?.title || item.ref.note_guid,
                      marked: false,
                      queue: card?.suspended ? -1 : 0,
                    }}
                    inDeck={false}
                    selected={!!card && chosen.has(card.id)}
                    selecting
                    status={item.status + " · Card " + (item.ref.card_ord + 1)}
                    disabled={disabled || busy}
                    select={(id) => {
                      const next = new Set(chosen);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      check(next);
                    }}
                  />
                );
              }}
            />
          ) : (
            <ScrollView contentContainerStyle={s.page}>
              <Button
                label="Time Machine"
                secondary
                icon="clock.arrow.circlepath"
                action={() => run(explore)}
              />
              <Button
                label="Open study set"
                secondary
                icon="folder"
                action={() => run(pick)}
                disabled={busy}
              />
              {shelf?.map((item) => (
                <Pressable
                  key={item.id ?? item.name}
                  accessibilityRole="button"
                  style={[
                    s.between,
                    s.panel,
                    { minHeight: 58, paddingHorizontal: 14, paddingVertical: 10 },
                  ]}
                  onPress={() =>
                    void run(async () => present(await resolve(await withMembers(item))))
                  }
                >
                  <Icon name={item.name === recent ? "calendar" : "folder.fill"} />
                  <Text style={[s.label, { flex: 1 }]}>{item.name}</Text>
                  <Text style={s.sub}>{cards(item.count ?? item.refs.length)}</Text>
                  <Icon name="chevron.right" size={14} />
                </Pressable>
              ))}
              {!!deleted?.length && (
                <View style={{ gap: 8 }}>
                  <Text style={s.heading}>Recently deleted</Text>
                  <Text style={s.sub}>Restore a set for 30 days after deletion.</Text>
                  {deleted.map(({ id, name, deletedAt }) => (
                    <Link
                      key={id}
                      label={"Restore " + name}
                      press={() =>
                        void run(async () => {
                          if (id && deletedAt) {
                            await restore(id, deletedAt);
                          }
                        })
                      }
                    />
                  ))}
                </View>
              )}
              {shelf?.length === 1 && !deleted?.length && (
                <View style={[s.center, { gap: 10 }]}>
                  <OrbitPlanet />
                  <Text style={[s.heading, { textAlign: "center" }]}>Study across decks</Text>
                  <Text style={[s.sub, { textAlign: "center" }]}>
                    Save a group of cards or share it with someone studying the same deck.
                  </Text>
                </View>
              )}
              <Button
                label="Select cards"
                icon="checkmark.circle"
                press={() => {
                  close();
                  if (!selected) toggle();
                }}
              />
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </>
  );
}
