import { useStudyLayout } from "./layout";
import { useButtonAction, useSyncClient, useSyncStatus, useMediaStatus } from "@orbit/react-hooks";
import { RecentCards } from "./worklist";
import { Outlook } from "./outlook";
import { router, Stack } from "expo-router";
import { getDocumentAsync } from "expo-document-picker";
import { File } from "expo-file-system";
import { Suspense, useDeferredValue, useState } from "react";
import { useCompactSearch } from "./split";
import { LibrarySplit, LibraryOverview } from "./library";
import { Alert, Text, View } from "react-native";
import { db, due, report } from "./collection";
import { useLibrary } from "./use-library";
import { managePairing } from "./pairing";
import { Queue, PlanetPair, Session, Today } from "./decks";
import { OrbitPlanet } from "./artwork";
import { Button, LoadError, Skeleton, color, s } from "./ui";

function SyncNotice() {
  const client = useSyncClient();
  const denied = useSyncStatus((state) => state.accessDenied);
  const mediaDenied = useMediaStatus((state) => state.accessDenied);
  const media = useMediaStatus((state) =>
    state.conflicts
      ? `${state.conflicts} attachment conflicts preserved`
      : state.offline
        ? "Attachment sync unavailable"
        : state.pending || state.receiving
          ? "Syncing attachments…"
          : "",
  );
  const count = useSyncStatus((state) => state.conflicts);
  const notice =
    useSyncStatus((state) => {
      if (!state.offline) return "";
      if (!state.pending) return "Offline · Saved on this device";
      return state.pending === 1
        ? "Offline · One change saved on this device"
        : "Offline · " + state.pending + " changes saved on this device";
    }) || media;
  return (
    <>
      {(denied || mediaDenied) && (
        <>
          <Text accessibilityLiveRegion="polite" style={s.sub}>
            Sync access expired or revoked · Saved on this device
          </Text>
          <Button secondary label="Retry sync" press={() => client.syncNow()} />
        </>
      )}
      {count > 0 ? (
        <Button
          secondary
          label={count === 1 ? "Compare one saved change" : "Compare " + count + " saved changes"}
          press={() => router.push("/conflicts")}
        />
      ) : !denied && !mediaDenied && notice ? (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          {notice}
        </Text>
      ) : null}
    </>
  );
}

export function LibraryScreen({ library = false }: { library?: boolean }) {
  return (
    <Suspense fallback={<DecksLoading />}>
      <Decks library={library} />
    </Suspense>
  );
}

function Decks({ library }: { library: boolean }) {
  const { data, error, refresh } = useLibrary();
  const { wide, pad } = useStudyLayout();
  const [selection, select] = useState("today");
  const [draft, setQuery] = useState("");
  const [available, setAvailable] = useState(false);
  const [pairing, setPairing] = useState(false);
  const today = pad && !library;
  const query = useDeferredValue(draft);
  const split = !pad && (wide || selection !== "today");
  const searchRef = useCompactSearch(split, draft);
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
      {!today && (
        <>
          <Stack.SearchBar
            ref={searchRef}
            placeholder="Find decks"
            placement={pad ? "integratedButton" : "stacked"}
            hideWhenScrolling={!pad}
            allowToolbarIntegration={pad}
            hideNavigationBar={false}
            obscureBackground={false}
            autoCapitalize="none"
            onChangeText={(e) => setQuery(e.nativeEvent.text)}
            onCancelButtonPress={() => setQuery("")}
          />
          <Stack.Toolbar placement="left">
            <Stack.Toolbar.Menu
              icon={
                available ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease"
              }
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
        </>
      )}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu
          icon="plus"
          accessibilityLabel="Add or import"
          disabled={busy || pairing}
        >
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
          <Stack.Toolbar.MenuAction
            icon="arrow.triangle.2.circlepath"
            onPress={() =>
              managePairing((work) => {
                setPairing(true);
                void work()
                  .catch(report)
                  .finally(() => setPairing(false));
              })
            }
          >
            Orbit Sync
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
  const lead = (
    <>
      {pairing ? (
        <Text accessibilityLiveRegion="polite" style={s.sub}>
          Preparing a separate collection…
        </Text>
      ) : (
        <SyncNotice />
      )}
      {fresh ? (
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
            <Button icon="plus" label="Create first note" press={() => router.push("/editor")} />
            <Button
              icon="tray.and.arrow.down"
              secondary
              label="Import deck"
              disabled={busy}
              action={() => start(() => pick().catch(report))}
            />
          </View>
        </View>
      ) : next ? (
        <Session deck={next} />
      ) : (
        <View
          style={[
            { alignItems: "center", justifyContent: "center", gap: 6 },
            pad && [s.panel, s.pad, { flexGrow: 1 }],
          ]}
        >
          <OrbitPlanet celebrate />
          <Text style={s.title}>All caught up</Text>
        </View>
      )}
    </>
  );
  const sample = fresh && !decks.some((d) => d.name === "Astronomy") && (
    <Button
      label="Try a sample deck"
      secondary
      icon="sparkles"
      disabled={busy}
      action={() => run(() => db.sampleDeck())}
    />
  );
  if (today)
    return (
      <>
        {header}
        <LibraryOverview
          data={data}
          lead={lead}
          sample={sample}
          select={(id) => router.push({ pathname: "/deck", params: { id } })}
        />
      </>
    );
  if (split)
    return (
      <LibrarySplit
        selection={selection}
        select={select}
        onDelete={() => {
          select("today");
          void refresh();
        }}
        data={data}
        query={draft}
        onSearch={setQuery}
        available={available}
        filter={setAvailable}
        busy={busy}
        pick={() => start(() => pick().catch(report))}
        lead={lead}
        sample={sample}
      />
    );
  return (
    <>
      {header}
      <Queue
        decks={decks}
        query={query}
        available={available}
        resetFilter={() => setAvailable(false)}
        header={
          searching || (library && !fresh) ? null : (
            <>
              {lead}
              {!fresh && <Today data={data} />}
            </>
          )
        }
        footer={
          !searching &&
          (!library || fresh) && (
            <View style={{ gap: 20 }}>
              {!fresh && (
                <>
                  <Outlook data={data} />
                  <RecentCards />
                </>
              )}
              {sample}
            </View>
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
