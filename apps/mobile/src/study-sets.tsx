import { withCleanup } from "@orbit/react-hooks";
import { initialSelection, localRow } from "./study-set-rows";
import { useCollectionWrite } from "./use-collection-write";
import { useState } from "react";
import { useStudyShelf, type StudySet } from "./use-study-shelf";
import { Alert, FlatList, Modal, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { cardKey } from "@orbit/contracts/study-sets";
import { studyShelfClient as store, report, cards } from "./collection";
import { Button, color, s } from "./ui";
import { TimeMachine, type HistoricalChange } from "./time-machine";
import { StudySetShelf, ShelfLink, recentSetName } from "./study-set-shelf";
import { Row } from "./browser-row";

import { resolveReview, type Review, loadHistory, pickPatch, sharePatch } from "./study-set-review";

interface StudySetsProps {
  /** Identifiers included in the selection. */
  selected?: Set<string>;
  /** Switches the current selection or visibility. */
  toggle: () => void;
  /** Reports completion to the caller. */
  finish: () => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
  /** Opens the matching cards in the browser. */
  browse: (ids: string[]) => void;
}

export function StudySets({ selected, toggle, finish, refresh, browse }: StudySetsProps) {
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
    await withCleanup(
      async () => {
        try {
          await work();
        } catch (e) {
          report(e);
        }
      },
      () => {
        wait(false);
      },
    );
  }
  async function explore() {
    timeline(await loadHistory());
  }
  function close() {
    timeline(undefined);
    set(undefined);
    closeShelf();
  }
  function present(result: Review) {
    set(result);
    rename(result.set.name);
    check(initialSelection(result));
  }
  async function pick() {
    const patch = await pickPatch();
    if (patch) present(patch);
  }
  async function open() {
    if (selected?.size) {
      const items = await store.cards([...selected], []);
      if (items.length !== selected.size) throw Error("Some cards are no longer available.");
      present({
        set: { name: "", refs: items.map((c) => c.ref) },
        selection: true,
        incoming: false,
        rows: items.map(localRow),
      });
    }
    await readShelf();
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
    const step = await write(() => store.change(pending, incoming));
    close();
    finish();
    refresh();
    Alert.alert("Updated " + cards(pending.length), "", [
      {
        text: "Undo",
        onPress: () =>
          void run(async () => {
            await write(() => store.undo(step));
            refresh();
          }),
      },
      { text: "Done" },
    ]);
  }
  return (
    <>
      <View style={s.between}>
        <ShelfLink
          label={selected?.size ? cards(selected.size) + " selected" : "Study sets"}
          press={() => void run(open)}
        />
        <ShelfLink label={selected ? "Done" : "Select"} press={toggle} />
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
            <ShelfLink label="Close" press={close} />
          </View>
          {history ? (
            <TimeMachine
              events={history.events}
              sets={history.sets}
              clear={() =>
                void run(async () => {
                  await store.clearHistory();
                  timeline(undefined);
                  await readShelf();
                })
              }
              review={(refs) =>
                void run(async () => {
                  const result = await resolveReview({ name: "", refs });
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
                        <ShelfLink
                          label="Share for study"
                          press={() => void run(() => sharePatch(name, selectedCards, false))}
                        />
                        <ShelfLink
                          label="Export states"
                          press={() => void run(() => sharePatch(name, selectedCards, true))}
                        />
                      </View>
                      <Text style={s.caption}>
                        Share for study suggests unsuspending selected cards. Export states also
                        includes suspensions.
                      </Text>
                      <View style={s.between}>
                        {selectedCards.some((c) => c.suspended) && (
                          <ShelfLink label="Unsuspend" press={() => void run(() => apply(false))} />
                        )}
                        {selectedCards.some((c) => !c.suspended) && (
                          <ShelfLink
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
                            <ShelfLink
                              key={item.id ?? item.name}
                              label={"Add to " + item.name}
                              press={() => void run(() => save(item.name))}
                            />
                          ))}
                      {!review.selection && review.set.name !== recentSetName && (
                        <View style={s.between}>
                          <ShelfLink
                            label="Remove selected"
                            press={() => void run(() => save(review.set.name, true))}
                          />
                          <ShelfLink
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
            <StudySetShelf
              shelf={shelf}
              deleted={deleted}
              restore={restore}
              busy={busy}
              run={run}
              explore={explore}
              pick={pick}
              present={present}
              select={() => {
                close();
                if (!selected) toggle();
              }}
            />
          )}
        </SafeAreaView>
      </Modal>
    </>
  );
}
