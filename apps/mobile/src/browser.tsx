import { CardList, CardListLoading } from "./browser-list";
import { useBrowserPages } from "./use-browser-pages";
import { useSavedSearches } from "./use-library";
import { StudySets } from "./study-sets";
import { useStudyLayout } from "./layout";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { filters, searchTerms, removeSearchTerm } from "@orbit/contracts/search";

import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, Menu, RNHostView, ToolbarItem } from "@expo/ui/swift-ui";
import { labelStyle } from "@expo/ui/swift-ui/modifiers";
import { TypeExamples } from "./type-examples";
import { CardSearch } from "./card-search";
import { StudySplit, DetailPane } from "./split";
import { CardInspector } from "./card-detail";

import { ScreenFrame, InSplitView, Icon, LoadError, color, s } from "./ui";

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

interface BrowseProps {
  /** Whether the browser was pushed onto the navigation stack. */
  pushed?: boolean;
}

export function Browse({ pushed = false }: BrowseProps) {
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
  const ready = pad || !wide || measured;
  const [width, measure] = useState(0);
  // The native tab sidebar already owns navigation on iPad. Measure the
  // remaining pane, including changes from window resizing and sidebar toggles.
  const columns = pad && width >= 680;
  const [selected, select] = useState<string | undefined>(card);
  const [examples, openExamples] = useState(false);
  const [text, query] = useState("");
  const [scope, filter] = useState(0);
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
  const { result, error, more, refresh, clear } = useBrowserPages(ready, deck, term, scoped);
  const split = !pad && (wide || !!selected);

  const active =
    selected && result?.blocks.some((block) => block.some((item) => item.id === selected))
      ? selected
      : result?.blocks[0]?.[0]?.id;
  const toggleCard = (id: string) => {
    choose((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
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
      ) : !result ? (
        <CardListLoading />
      ) : (
        <CardList
          tools={
            <>
              <StudySets
                selected={checked}
                toggle={() => choose(checked ? undefined : new Set())}
                finish={() => choose(undefined)}
                refresh={refresh}
                browse={(ids) => {
                  limit(ids);
                  query("");
                  select(undefined);
                  filter(0);
                }}
              />
              {members && (
                <Pressable accessibilityRole="button" onPress={() => limit(undefined)}>
                  <Text style={[s.caption, { color: color.accent }]}>Clear study set filter</Text>
                </Pressable>
              )}
            </>
          }
          checked={checked}
          toggle={toggleCard}

          selection={split || columns ? active : undefined}
          select={split || columns ? select : undefined}
          page={result}
          scope={scope}
          text={text}
          more={more}
          inDeck={pushed}
        />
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
          clear();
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
      tintColor={scope ? color.accent : undefined}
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

export default Browse;
