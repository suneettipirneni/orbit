import { cardRevision, useCardRevision } from "./card-revision";
import { Row } from "./browser-row";
import { useSavedSearches } from "./use-library";
import { StudySets } from "./study-sets";
import { useStudyLayout } from "./layout";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { filters, searchTerms, removeSearchTerm } from "@orbit/contracts/search";
import { pendingRead } from "@orbit/react-hooks";
import { useSyncStatus, useSyncClient } from "@orbit/sync-client/react";
import { Suspense, use, startTransition, useCallback, useRef, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { cards, cardBrowser, message, type CardRow, type CardPage } from "./collection";
import { Button, Menu, RNHostView, ToolbarItem } from "@expo/ui/swift-ui";
import { labelStyle } from "@expo/ui/swift-ui/modifiers";
import { TypeExamples } from "./type-examples";
import { CardSearch } from "./card-search";
import { StudySplit, DetailPane } from "./split";
import { CardInspector } from "./card-detail";

import {
  ScreenFrame,
  InSplitView,
  groupRow,
  cardInset,
  Icon,
  LoadError,
  Skeleton,
  color,
  s,
} from "./ui";

const labels = ["All cards", "Due", "New", "Learning", "Review", "Marked", "Suspended", "Buried"];
const scopes = [
  "",
  "is:due",
  "is:new",
  "is:learn",
  "is:review",
  "tag:re:^marked$",
  "is:suspended",
  "is:buried",
];

const keyFor = (item: CardRow) => item.id;

export default function Browse({ pushed = false }: { pushed?: boolean }) {
  const { deck, name, card } = useLocalSearchParams<{
    deck?: string;
    name?: string;
    card?: string;
  }>();
  const { wide, pad } = useStudyLayout();
  // The pinned search field sits outside the list's automatic scroll insets.
  const headerHeight = useHeaderHeight();

  // Let SwiftUI measure the sidebar before React lays out the result rows.
  // Doing both during a native stack transition can block text measurement.
  const [measured, setMeasured] = useState(false);
  const client = useSyncClient();
  const revision = useSyncStatus((state) => state.revision ?? 0);
  const ready = pad || !wide || measured;
  const [width, measure] = useState(0);
  // The native tab sidebar already owns navigation on iPad. Measure the
  // remaining pane, including changes from window resizing and sidebar toggles.
  const columns = pad && width >= 680;
  const [selected, select] = useState<string | undefined>(card);
  const [examples, openExamples] = useState(false);
  const [text, query] = useState("");
  const [scope, filter] = useState(0);
  const [initial, reset] = useState(pendingRead<CardPage>);
  const [result, show] = useState<CardPage>();
  const [error, fail] = useState("");
  const loadMore = useRef<(() => void) | undefined>(undefined);
  const [members, limit] = useState<string[]>();
  const [checked, choose] = useState<Set<string>>();
  const searches = useSavedSearches();
  const savedNames = Object.keys(searches).sort((a, b) => a.localeCompare(b));
  function openSaved(name: string) {
    select(undefined);
    limit(undefined);
    filter(0);
    query(searches[name]);
  }
  // Keep existing matches visible while the user chooses a filter value.
  const last = text.endsWith(":") ? searchTerms(text).at(-1) : undefined;
  const term =
    last && last.valueStart === text.length && Object.hasOwn(filters, last.key)
      ? removeSearchTerm(text, last)
      : text.trim();
  const scoped = members
    ? "cid:" + members.join(",") + (scopes[scope] ? " " + scopes[scope] : "")
    : scopes[scope];
  const rowsRevision = useCardRevision();
  // Only the all-cards list uses a stateless primary-key cursor. Filtered
  // searches own native snapshots and must release them on blur.
  const retained = useRef<
    | { revision: typeof rowsRevision; initial: typeof initial; cursor: CardPage["cursor"] }
    | undefined
  >(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      let active = true;
      const unfiltered = !term && !scoped && !deck;
      const prior = retained.current;
      retained.current = undefined;
      let cursor: CardPage["cursor"];
      async function fetchPage() {
        if (!active) return;
        loadMore.current = undefined;
        try {
          const continuation = cursor;
          const page = continuation
            ? await cardBrowser.next(continuation)
            : await cardBrowser.browse(term, scoped, deck || null);
          // The native actor closes search cursors when a sync page lands.
          // Drop a late page even if React has yet to clean up this effect.
          if (
            !active ||
            cardRevision() !== rowsRevision ||
            (client.getSnapshot().revision ?? 0) !== revision
          ) {
            if (page.cursor) void cardBrowser.close(page.cursor);
            return;
          }
          cursor = page.cursor;
          if (unfiltered) retained.current = { revision: rowsRevision, initial, cursor };
          loadMore.current = cursor ? fetchPage : undefined;
          initial.resolve(page);
          startTransition(() => {
            fail("");
            show((previous) =>
              continuation && previous ? { ...page, rows: previous.rows.concat(page.rows) } : page,
            );
          });
        } catch (e) {
          if (
            active &&
            cardRevision() === rowsRevision &&
            (client.getSnapshot().revision ?? 0) === revision
          ) {
            retained.current = undefined;
            fail(message(e));
          }
        }
      }
      const timer = term ? setTimeout(fetchPage, 90) : undefined;
      if (unfiltered && prior && prior.revision === rowsRevision && prior.initial === initial) {
        cursor = prior.cursor;
        retained.current = prior;
        loadMore.current = cursor ? fetchPage : undefined;
      } else if (!term) void fetchPage();
      return () => {
        active = false;
        clearTimeout(timer);
        loadMore.current = undefined;
        if (cursor) void cardBrowser.close(cursor);
      };
    }, [deck, term, scoped, initial, ready, revision, rowsRevision, client]),
  );
  const split = !pad && (wide || !!selected);

  const active =
    selected && result?.rows.some((item) => item.id === selected) ? selected : result?.rows[0]?.id;
  const toggleCard = useCallback((id: string) => {
    choose((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const list = (
    <>
      {examples && (
        <TypeExamples
          deck={deck}
          close={() => openExamples(false)}
          browse={(value) => {
            select(undefined);
            filter(0);
            limit(undefined);
            query(value);
            openExamples(false);
          }}
        />
      )}
      <CardSearch
        text={text}
        scope={scope ? labels[scope] : undefined}
        clearScope={() => {
          select(undefined);
          filter(0);
        }}
        change={(value) => {
          select(undefined);
          query(value);
        }}
      />
      {error ? (
        <LoadError error={error} />
      ) : (
        <Suspense fallback={<CardListLoading />}>
          <CardList
            tools={
              <>
                <StudySets
                  selected={checked}
                  toggle={() => choose(checked ? undefined : new Set())}
                  finish={() => choose(undefined)}
                  refresh={() => reset(pendingRead<CardPage>())}
                  browse={(ids) => {
                    limit(ids);
                    query("");
                    select(undefined);
                    filter(0);
                  }}
                />
                {members && (
                  <Pressable accessibilityRole="button" onPress={() => limit(undefined)}>
                    <Text style={[s.caption, { color: color.blue }]}>Clear study set filter</Text>
                  </Pressable>
                )}
              </>
            }
            checked={checked}
            toggle={toggleCard}
            initial={initial.promise}
            selection={split || columns ? active : undefined}
            select={split || columns ? select : undefined}
            page={result}
            scope={scope}
            text={text}
            more={() => loadMore.current?.()}
            inDeck={pushed}
          />
        </Suspense>
      )}
    </>
  );
  const empty = (
    <View style={[s.screen, s.center]}>
      <Icon name="rectangle.stack" size={44} tint={color.muted} />
      <Text style={s.heading}>{result || error ? "No card selected" : "Loading cards"}</Text>
    </View>
  );
  const detail =
    active && !error ? (
      <CardInspector
        key={active}
        id={active}
        onDeleted={() => {
          select(undefined);
          show(undefined);
          reset(pendingRead<CardPage>());
        }}
      />
    ) : pad ? (
      empty
    ) : (
      <DetailPane>{empty}</DetailPane>
    );
  if (split)
    return (
      <StudySplit
        title={name || "Cards"}
        selected={!!selected}
        onBack={() => select(undefined)}
        actions={
          <>
            {pushed && (
              <ToolbarItem placement="topBarLeading">
                <Button
                  label="Back"
                  systemImage="chevron.backward"
                  modifiers={[labelStyle("iconOnly")]}
                  onPress={() => (router.canGoBack() ? router.back() : router.navigate("/"))}
                />
              </ToolbarItem>
            )}
            <ToolbarItem placement="topBarTrailing">
              <Menu
                label={"Filter cards, " + labels[scope]}
                systemImage={
                  scope ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"
                }
                modifiers={[labelStyle("iconOnly")]}
              >
                {labels.map((label, i) => (
                  <Button
                    key={label}
                    label={label}
                    systemImage={scope === i ? "checkmark" : undefined}
                    onPress={() => {
                      select(undefined);
                      filter(i);
                    }}
                  />
                ))}
                {savedNames.length > 0 && (
                  <Menu label="Saved searches" systemImage="bookmark">
                    {savedNames.map((name) => (
                      <Button key={name} label={name} onPress={() => openSaved(name)} />
                    ))}
                  </Menu>
                )}
                <Button
                  label="Note types & templates"
                  systemImage="doc.on.doc"
                  onPress={() => openExamples(true)}
                />
              </Menu>
            </ToolbarItem>
            <ToolbarItem placement="topBarTrailing">
              <Button
                label="Add note"
                systemImage="plus"
                modifiers={[labelStyle("iconOnly")]}
                onPress={() => router.push({ pathname: "/editor", params: { deck } })}
              />
            </ToolbarItem>
          </>
        }
        sidebar={
          <RNHostView>
            <View
              style={{ flex: 1 }}
              onLayout={(event) => {
                if (event.nativeEvent.layout.width > 0) setMeasured(true);
              }}
            >
              {list}
            </View>
          </RNHostView>
        }
      >
        {detail}
      </StudySplit>
    );
  const filterMenu = (
    <Stack.Toolbar.Menu
      accessibilityLabel={"Filter cards, " + labels[scope]}
      icon={scope ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"}
      tintColor={scope ? color.blue : undefined}
    >
      {labels.map((label, i) => (
        <Stack.Toolbar.MenuAction
          key={label}
          isOn={i === scope}
          onPress={() => {
            select(undefined);
            filter(i);
          }}
        >
          {label}
        </Stack.Toolbar.MenuAction>
      ))}
      {savedNames.length > 0 && (
        <Stack.Toolbar.Menu title="Saved searches" icon="bookmark">
          {savedNames.map((name) => (
            <Stack.Toolbar.MenuAction key={name} onPress={() => openSaved(name)}>
              {name}
            </Stack.Toolbar.MenuAction>
          ))}
        </Stack.Toolbar.Menu>
      )}
      <Stack.Toolbar.MenuAction icon="doc.on.doc" onPress={() => openExamples(true)}>
        Note types &amp; templates
      </Stack.Toolbar.MenuAction>
    </Stack.Toolbar.Menu>
  );
  return (
    <>
      <Stack.Screen
        options={{
          title: pad ? "" : name || "Browse",
          headerBackVisible: pushed,
          headerTransparent: true,
        }}
      />
      {!pad && !pushed && <Stack.Toolbar placement="left">{filterMenu}</Stack.Toolbar>}
      <Stack.Toolbar placement={pad ? "left" : "right"}>
        {pad || pushed ? filterMenu : null}
        <Stack.Toolbar.Button
          icon="plus"
          accessibilityLabel="Add note"
          onPress={() => router.push({ pathname: "/editor", params: { deck: deck || undefined } })}
        />
      </Stack.Toolbar>
      {pad ? (
        <ScreenFrame>
          <InSplitView value={true}>
            <View
              style={[s.screen, { flexDirection: "row", paddingTop: headerHeight }]}
              onLayout={(e) => measure(e.nativeEvent.layout.width)}
            >
              <View
                style={
                  columns
                    ? {
                        width: Math.min(380, width * 0.39),
                        borderRightWidth: 1,
                        borderColor: color.line,
                      }
                    : s.screen
                }
              >
                <Text
                  accessibilityRole="header"
                  numberOfLines={1}
                  style={[s.title, { fontSize: 34, marginHorizontal: 20, marginTop: 6 }]}
                >
                  {name || "Browse"}
                </Text>
                {list}
              </View>
              {columns && <View style={s.screen}>{detail}</View>}
            </View>
          </InSplitView>
        </ScreenFrame>
      ) : (
        <View style={[s.screen, { paddingTop: headerHeight }]}>{list}</View>
      )}
    </>
  );
}

function CardList({
  tools,
  checked,
  toggle,
  selection,
  select,
  initial,
  page,
  scope,
  text,
  more,
  inDeck,
}: {
  tools: React.ReactNode;
  checked?: Set<string>;
  toggle: (id: string) => void;
  selection?: string;
  select?: (id: string) => void;
  initial: Promise<CardPage>;
  page?: CardPage;
  scope: number;
  text: string;
  more: () => void;
  inDeck: boolean;
}) {
  const result = page ?? use(initial);
  const renderRow = useCallback(
    ({ item, index }: { item: CardRow; index: number }) => (
      <View style={!select && groupRow(index, result.rows.length)}>
        {!select && index > 0 && <View style={[s.line, { marginLeft: cardInset }]} />}
        <Row
          item={item}
          inDeck={inDeck}
          selected={checked ? checked.has(item.id) : selection === item.id}
          selecting={!!checked}
          select={checked ? toggle : select}
        />
      </View>
    ),
    [inDeck, selection, select, checked, toggle, result.rows.length],
  );
  return (
    <ScreenFrame transparent>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.page, { gap: 0 }, select && { paddingHorizontal: 10 }]}
        style={[s.screen, select && { backgroundColor: "transparent" }]}
        removeClippedSubviews
        windowSize={7}
        data={result.rows}
        keyExtractor={keyFor}
        onEndReachedThreshold={0.75}
        onEndReached={more}
        ListHeaderComponent={
          <View style={{ gap: 6, paddingBottom: 12, paddingHorizontal: select ? 10 : 0 }}>
            {tools}
            <Text accessibilityLiveRegion="polite" accessibilityRole="header" style={s.heading}>
              {cards(result.total)}
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={s.center}>
            <Icon name="rectangle.stack" size={38} tint={color.muted} />
            <Text style={s.heading}>{text || scope ? "No matching cards" : "No cards yet"}</Text>
            <Text style={s.sub}>
              {text || scope ? "Try another search or filter." : "Add a note to get started."}
            </Text>
          </View>
        }
        renderItem={renderRow}
      />
    </ScreenFrame>
  );
}

function CardListLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading cards"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
      <Skeleton width="85%" height={18} />
      <Skeleton width="45%" height={14} />
    </View>
  );
}
