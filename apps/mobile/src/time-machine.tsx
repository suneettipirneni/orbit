import { useEffect, useMemo, useState } from "react";
import { Alert, FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { cardKey, type CardRef } from "@orbit/contracts/study-sets";
import { DatePicker, Host, Picker, Text as Option } from "@expo/ui/swift-ui";
import { pickerStyle, tag } from "@expo/ui/swift-ui/modifiers";
import { Button, color, Icon, s } from "./ui";
import { parseChangeQuery, compileChangeFilter } from "@orbit/contracts/change-query";
import { CardSearch } from "./card-search";
import { cards, db, message } from "./collection";

export type HistoricalChange = {
  ref: CardRef;
  field: string;
  before: string;
  after: string;
  time: number;
  source: string;
  title?: string;
  id?: string;
  deck?: string;
};
function category(event: HistoricalChange) {
  if (event.field === "State") return event.after === "Active" ? "Unsuspended" : "Suspended";
  if (event.field.startsWith("Set · ")) return "Study sets";
  return event.field;
}
function Choice({ title, active, choose }: { title: string; active: boolean; choose: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={choose}
      style={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 10,
        backgroundColor: active ? color.selected : color.surface,
        borderRadius: 12,
      }}
    >
      <Text style={[s.caption, { color: active ? color.blue : color.text }]}>{title}</Text>
    </Pressable>
  );
}
type Match = (event: HistoricalChange, steps: number) => boolean;
async function changeSearch(query: string): Promise<Match> {
  const tree = parseChangeQuery(query);
  if (!tree) {
    const needle = query.toLowerCase();
    return (e) =>
      [e.title, e.deck, e.field, e.before, e.after, e.source, category(e)].some((s) =>
        s?.toLowerCase().includes(needle),
      );
  }
  const lookups = new Map<string, Set<string>>();
  const match = compileChangeFilter<string>(tree, (expression) => {
    if (!lookups.has(expression)) lookups.set(expression, new Set());
    return lookups.get(expression)!;
  });
  for (const [expression, ids] of lookups) {
    for (const id of await db.matchingCards(expression)) ids.add(id);
  }
  return (e, steps) => match({ ...e, origin: e.source }, category(e), steps, e.id);
}
function useChangeSearch(text: string): { match?: Match; error?: string } {
  const query = text.trim();
  const [result, set] = useState<{ query: string; match?: Match; error?: string }>();
  useEffect(() => {
    if (!query) return;
    let active = true;
    const timer = setTimeout(() => {
      changeSearch(query).then(
        (match) => {
          if (active) set({ query, match });
        },
        (error) => {
          if (active) set({ query, error: message(error) });
        },
      );
    }, 140);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return query && query === result?.query ? result : {};
}

const durations = { "1 hour": 1, "24 hours": 24, "7 days": 168, "30 days": 720 };
export function TimeMachine({
  events,
  sets,
  review,
  clear,
}: {
  events: HistoricalChange[];
  sets: { name: string; refs: CardRef[] }[];
  review: (refs: CardRef[]) => void;
  clear: () => void;
}) {
  const [query, search] = useState("");
  const result = useChangeSearch(query);
  const [now] = useState(Date.now);
  const [setName, scopeTo] = useState("");
  const selected = sets.find((set) => set.name === setName);
  const members = useMemo(() => selected && new Set(selected.refs.map(cardKey)), [selected]);
  const [hours, setHours] = useState(24);
  const [bucket, pick] = useState<number>();
  const [net, toggle] = useState(true);
  const [type, filter] = useState("All");
  const [custom, dates] = useState<{ from: number; to: number }>();
  const until = custom?.to ?? now;
  const duration = custom ? custom.to - custom.from : hours * 3600000;
  function range(from: number, to: number) {
    pick(undefined);
    filter("All");
    dates({ from, to });
  }
  const bins = Array<number>(24).fill(0);
  const period = events.filter((e) => {
    if (e.time > until) return false;
    if (
      members &&
      (e.field.startsWith("Set · ") ? e.field !== "Set · " + setName : !members.has(cardKey(e.ref)))
    )
      return false;
    const index = Math.min(23, Math.floor(((e.time - until + duration) * 24) / duration));
    if (index < 0) return false;
    bins[index]++;
    return bucket === undefined || index === bucket;
  });
  const changes = new Map<string, HistoricalChange>();
  const activity = new Map<string, HistoricalChange[]>();
  const counts = new Map<string, number>();
  for (const row of net ? period : []) {
    const card = cardKey(row.ref);
    const key = card + row.field;
    const events = activity.get(card);
    if (events) events.push(row);
    else activity.set(card, [row]);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    changes.set(key, { ...row, before: changes.get(key)?.before ?? row.before });
  }
  const rows = net
    ? [...changes.values()].filter((e) => e.before !== e.after).sort((a, b) => a.time - b.time)
    : period;
  const matches = result.match;
  const filtered = matches
    ? rows.filter((e) => matches(e, counts.get(cardKey(e.ref) + e.field) ?? 1))
    : query.trim()
      ? []
      : rows;
  const visible = filtered.filter((e) => type === "All" || category(e) === type).reverse();
  const refs = [...new Map(visible.map((e) => [cardKey(e.ref), e.ref])).values()];
  const start = until - duration + ((bucket ?? 0) * duration) / 24;
  const end = bucket === undefined ? until : start + duration / 24;
  const date = (ms: number) =>
    new Date(ms).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      data={visible}
      keyExtractor={(row, i) =>
        net ? JSON.stringify([cardKey(row.ref), row.field, start, end, setName]) : String(i)
      }
      contentContainerStyle={s.page}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <CardSearch
            changes
            text={query}
            change={(text) => {
              filter("All");
              search(text);
            }}
          />
          {sets.length > 0 && (
            <View style={s.between}>
              <Text style={s.label}>Study set</Text>
              <Host style={{ flex: 1, height: 36 }} alignment="trailing">
                <Picker
                  label="Study set"
                  selection={setName}
                  modifiers={[pickerStyle("menu")]}
                  onSelectionChange={(name) => {
                    scopeTo(name);
                    filter("All");
                    pick(undefined);
                  }}
                >
                  <Option modifiers={[tag("")]}>Entire collection</Option>
                  {sets.map((set) => (
                    <Option key={set.name} modifiers={[tag(set.name)]}>
                      {set.name}
                    </Option>
                  ))}
                </Picker>
              </Host>
            </View>
          )}
          <View style={[s.row, { gap: 6, flexWrap: "wrap" }]}>
            {Object.entries(durations).map(([key, h]) => (
              <Choice
                key={key}
                title={key}
                active={!custom && hours === h}
                choose={() => {
                  dates(undefined);
                  setHours(h);
                  pick(undefined);
                  filter("All");
                }}
              />
            ))}
            <Choice title="Dates" active={!!custom} choose={() => range(until - duration, until)} />
          </View>
          {custom &&
            (["from", "to"] as const).map((key) => (
              <Host key={key} matchContents={{ vertical: true }} style={{ width: "100%" }}>
                <DatePicker
                  title={key === "from" ? "From" : "To"}
                  selection={new Date(custom[key])}
                  range={{
                    start: new Date(key === "from" ? now - 720 * 3600000 : custom.from + 1),
                    end: new Date(key === "from" ? custom.to - 1 : now),
                  }}
                  displayedComponents={["date", "hourAndMinute"]}
                  onDateChange={(selected) => {
                    const value = new Date(selected);
                    value.setSeconds(key === "from" ? 0 : 59, key === "from" ? 0 : 999);
                    const from =
                      key === "from" ? Math.max(now - 720 * 3600000, +value) : custom.from;
                    const to = key === "to" ? Math.min(now, +value) : custom.to;
                    if (from < to) range(from, to);
                  }}
                />
              </Host>
            ))}
          <View style={{ backgroundColor: color.surface, padding: 16, borderRadius: 14, gap: 9 }}>
            <View style={s.between}>
              <Text style={s.label}>
                {period.length} {period.length === 1 ? "event" : "events"}
              </Text>
            </View>
            <Text style={s.sub}>
              {date(start)} → {date(end)}
            </Text>
            {bins.some(Boolean) && (
              <>
                {" "}
                <View style={{ height: 72, flexDirection: "row", gap: 3 }}>
                  {bins.map((count, i) => (
                    <Pressable
                      key={i}
                      accessibilityRole="button"
                      accessibilityLabel={
                        date(until - duration + (i * duration) / 24) + ", " + count + " events"
                      }
                      accessibilityState={{ selected: i === bucket }}
                      onPress={() => {
                        pick(i === bucket ? undefined : i);
                        filter("All");
                      }}
                      style={{ flex: 1, justifyContent: "flex-end" }}
                    >
                      <View
                        style={{
                          height: count ? Math.max(3, (70 * count) / Math.max(...bins)) : 1,
                          backgroundColor:
                            count && (bucket === undefined || bucket === i)
                              ? color.blue
                              : color.line,
                          borderRadius: 4,
                        }}
                      />
                    </Pressable>
                  ))}
                </View>
                <Text style={s.caption}>Tap a bar to isolate a period. Tap again to reset.</Text>
              </>
            )}
          </View>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <Choice
              title="Net changes"
              active={net}
              choose={() => {
                toggle(true);
                filter("All");
              }}
            />
            <Choice
              title="All events"
              active={!net}
              choose={() => {
                toggle(false);
                filter("All");
              }}
            />
          </View>
          {rows.length > 0 && (
            <ScrollView horizontal contentContainerStyle={{ gap: 6 }}>
              {["All", ...new Set(rows.map(category))].map((key) => (
                <Choice key={key} title={key} active={type === key} choose={() => filter(key)} />
              ))}
            </ScrollView>
          )}
          {refs.length > 0 ? (
            <Button label={"Review " + cards(refs.length)} press={() => review(refs)} />
          ) : (
            <Text style={s.sub}>
              {result.error ||
                (query.trim() && !matches ? "Searching…" : "No matching changes in this period.")}
            </Text>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <HistoryRow
          item={item}
          date={date}
          count={counts.get(cardKey(item.ref) + item.field) ?? 1}
          events={activity.get(cardKey(item.ref))}
        />
      )}
      ListFooterComponent={
        events.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            style={{ paddingVertical: 16 }}
            onPress={() =>
              Alert.alert(
                "Clear Time Machine?",
                "Remove history for the entire profile, including Unsuspended today. Cards and saved sets stay intact.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Clear history", style: "destructive", onPress: clear },
                ],
              )
            }
          >
            <Text style={[s.label, { color: color.red }]}>Clear history…</Text>
          </Pressable>
        ) : undefined
      }
    />
  );
}

function HistoryRow({
  item,
  date,
  count,
  events,
}: {
  item: HistoricalChange;
  date: (time: number) => string;
  count: number;
  events?: HistoricalChange[];
}) {
  const [expanded, toggle] = useState(false);
  const [whole, setWhole] = useState(false);
  const [limit, show] = useState(5);
  const title = item.title || "Unavailable card";
  const single = count === 1;
  const all = single || whole;
  const steps =
    expanded && events ? (all ? events : events.filter((e) => e.field === item.field)) : [];
  return (
    <View style={{ gap: 3, paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line }}>
      <Text style={s.label} numberOfLines={2}>
        {title}
      </Text>
      <Text style={s.body}>
        {item.field} · {item.before} → {item.after}
      </Text>
      <Text style={s.caption}>
        {date(item.time)} · {item.source}
      </Text>
      {events && events.length > 1 && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={(expanded ? "Hide" : "Show") + " history for " + title}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9 }}
          onPress={() => {
            toggle(!expanded);
            setWhole(false);
            show(5);
          }}
        >
          <Icon size={11} name={expanded ? "chevron.down" : "chevron.right"} />
          <Text style={[s.caption, { color: color.blue }]}>
            {single ? "Card history · " + events.length : count + " events"}
          </Text>
        </Pressable>
      )}
      {expanded && events && (
        <>
          {!single && events.length > count && (
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
              <Choice
                title="This change"
                active={!whole}
                choose={() => {
                  setWhole(false);
                  show(5);
                }}
              />
              <Choice
                title={"Whole card · " + events.length}
                active={whole}
                choose={() => {
                  setWhole(true);
                  show(5);
                }}
              />
            </View>
          )}
          {steps.slice(0, limit).map((event, index) => (
            <View key={index} style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ width: 14, alignItems: "center" }}>
                {index > 0 && (
                  <View
                    style={{
                      position: "absolute",
                      top: 0,
                      height: 10,
                      width: 1,
                      backgroundColor: color.line,
                    }}
                  />
                )}
                {index + 1 < steps.length && (
                  <View
                    style={{
                      position: "absolute",
                      top: 10,
                      bottom: 0,
                      width: 1,
                      backgroundColor: color.line,
                    }}
                  />
                )}
                <View
                  style={{
                    width: 7,
                    height: 7,
                    marginTop: 6,
                    borderRadius: 4,
                    backgroundColor: index + 1 === steps.length ? color.blue : color.muted,
                  }}
                />
              </View>
              <View style={{ gap: 3, flex: 1, paddingBottom: 12 }}>
                <Text style={s.caption}>
                  {date(event.time)} · {event.source}
                </Text>
                <Text style={s.body}>
                  {all ? event.field + " · " : ""}
                  {event.before} → {event.after}
                </Text>
              </View>
            </View>
          ))}
          {limit < steps.length && (
            <Pressable
              accessibilityRole="button"
              onPress={() => show(limit + 5)}
              style={{ padding: 8 }}
            >
              <Text style={[s.caption, { color: color.blue }]}>
                Show next {Math.min(steps.length - limit, 5)}{" "}
                {steps.length - limit === 1 ? "event" : "events"}
              </Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
