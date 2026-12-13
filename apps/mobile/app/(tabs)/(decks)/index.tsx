import { useButtonAction } from "@orbit/react-hooks";
import { Outlook } from "../../../src/outlook";
import { router, Stack } from "expo-router";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { Suspense, useDeferredValue, useState } from "react";
import { Alert, Text, View } from "react-native";
import { db, due, report, useLibrary } from "../../../src/collection";
import { Queue, PlanetPair, Session, Today } from "../../../src/decks";
import { OrbitPlanet } from "../../../src/artwork";
import { Button, LoadError, Skeleton, color, s } from "../../../src/ui";

export default function DecksScreen() {
  return (
    <Suspense fallback={<DecksLoading />}>
      <Decks />
    </Suspense>
  );
}

function Decks() {
  const { data, error, refresh } = useLibrary();
  const [draft, setQuery] = useState("");
  const query = useDeferredValue(draft);
  const [available, setAvailable] = useState(false);
  const { pending: busy, run: start } = useButtonAction();
  function run(action: () => Promise<void>) {
    start(async () => {
      try {
        await action();
      } catch (e) {
        report(e);
      } finally {
        await refresh();
      }
    });
  }
  async function pick() {
    const result = await getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return;
    const { name, uri } = result.assets[0];
    const dispose = () => new File(uri).delete();
    if (!name.toLowerCase().endsWith(".apkg")) {
      dispose();
      Alert.alert("Choose a deck package", "Export a deck as an .apkg file from Orbit or Anki.");
      return;
    }
    const start = (keep: boolean) =>
      run(async () => {
        try {
          const summary = await db.importDeck(uri, keep);
          Alert.alert("Import complete", summary);
        } finally {
          dispose();
        }
      });
    Alert.alert(
      "Import " + name + "?",
      "Existing notes stay unchanged. Keep the deck’s review schedule or start with new cards.",
      [
        { text: "Keep schedule", onPress: () => start(true) },
        { text: "Start fresh", onPress: () => start(false) },
        { text: "Cancel", style: "cancel", onPress: dispose },
      ],
    );
  }
  const header = (
    <>
      <Stack.Screen
        options={{
          title: "Decks",
          headerLargeTitleEnabled: true,
          headerTransparent: true,
          headerLargeTitleShadowVisible: false,
        }}
      />
      <Stack.SearchBar
        placeholder="Find decks"
        placement="stacked"
        hideWhenScrolling
        allowToolbarIntegration={false}
        hideNavigationBar={false}
        obscureBackground={false}
        autoCapitalize="none"
        onChangeText={(e) => setQuery(e.nativeEvent.text)}
        onCancelButtonPress={() => setQuery("")}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Menu
          icon={available ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"}
          tintColor={available ? color.blue : undefined}
          accessibilityLabel="Filter decks"
        >
          <Stack.Toolbar.MenuAction isOn={!available} onPress={() => setAvailable(false)}>
            All decks
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction isOn={available} onPress={() => setAvailable(true)}>
            Available today
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="plus" accessibilityLabel="Add or import" disabled={busy}>
          <Stack.Toolbar.MenuAction icon="square.and.pencil" onPress={() => router.push("/editor")}>
            Add note
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="rectangle.stack.badge.plus"
            onPress={() => router.push("/deck-name")}
          >
            New deck
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon="tray.and.arrow.down"
            onPress={() => start(() => pick().catch(report))}
          >
            Import deck
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );
  if (!data || error)
    return (
      <>
        {header}
        <LoadError error={error} retry={refresh} />
      </>
    );
  const decks = data.decks;

  const searching = !!query.trim() || available;
  const next = decks.find((d) => due(d) > 0);
  const fresh = !decks.some((d) => d.totalIncludingChildren);
  return (
    <>
      {header}
      <Queue
        decks={decks}
        query={query}
        available={available}
        resetFilter={() => setAvailable(false)}
        header={
          searching ? null : fresh ? (
            <View style={{ gap: 18, paddingTop: 14 }}>
              <PlanetPair />
              <View style={{ gap: 6, alignItems: "center" }}>
                <Text maxFontSizeMultiplier={1.8} style={[s.title, { textAlign: "center" }]}>
                  Start your collection
                </Text>
                <Text style={[s.sub, { textAlign: "center", maxWidth: 285 }]}>
                  Write your first note or bring in a deck you already study.
                </Text>
              </View>
              <View style={{ gap: 10 }}>
                <Button
                  icon="plus"
                  label="Create first note"
                  press={() => router.push("/editor")}
                />
                <Button
                  icon="tray.and.arrow.down"
                  secondary
                  label="Import deck"
                  disabled={busy}
                  action={() => start(() => pick().catch(report))}
                />
              </View>
            </View>
          ) : (
            <>
              {next ? (
                <Session deck={next} />
              ) : (
                <View style={{ alignItems: "center", gap: 6 }}>
                  <OrbitPlanet celebrate />
                  <Text style={s.title}>All caught up</Text>
                </View>
              )}
              <Today data={data} />
            </>
          )
        }
        footer={
          !searching && (
            <>
              {!fresh && <Outlook data={data} />}
              {fresh && !decks.some((d) => d.name === "Astronomy") && (
                <Button
                  label="Try a sample deck"
                  secondary
                  icon="sparkles"
                  disabled={busy}
                  action={() => run(() => db.sampleDeck())}
                />
              )}
            </>
          )
        }
      />
    </>
  );
}

function DecksLoading() {
  return (
    <View
      accessible
      accessibilityLabel="Loading decks"
      accessibilityState={{ busy: true }}
      style={[s.screen, { gap: 20, paddingHorizontal: 20, paddingTop: 60 }]}
    >
      <Skeleton width="40%" height={22} />
      <Skeleton width="100%" height={114} />
      <Skeleton width="60%" height={18} />
      <Skeleton width="70%" height={18} />
      <Skeleton width="50%" height={18} />
    </View>
  );
}
