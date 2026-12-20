# Orbit mobile

Orbit for iPhone and iPad uses Expo SDK 58, React Native and Expo Router. Today, Decks, Statistics, Browse and Settings have independent native navigation stacks. On iPhone, choose a day in Today to see its answers and study time. Swipe through Up next to choose a session. The colored rings show the mix of answers for each day.

In Decks, filter the catalog by study phase, swipe through featured decks or browse shelves by availability. Tap a cover for details or touch and hold for quick actions. Search includes subdecks. Browsing inside a deck leaves the Browse tab independent. The editor and deck naming open as sheets.

Settings includes Orbit Sync and device preferences for appearance, the deck gallery, recent cards, swipe ratings and haptic feedback. Turn off Deck gallery to see the expandable deck list. These preferences stay on the device when switching collections.

Study is a full-screen session. The stack thins as the queue shrinks. The background colors reflect the session’s ratings. Reduce Transparency uses a solid surface and Reduce Motion stops the background and card movement. At large text sizes the ratings move into two rows.

With a hardware keyboard, press **Space** or **Return** to reveal the answer. Press either key again for **Good**, or use **1** for Again, **2** for Hard, **3** for Good and **4** for Easy. Number keys have no effect until the answer is visible.

Tap a question or use **Show answer** to reveal the answer with light haptic feedback. On cards with links or media, tap outside the controls. Then tap a rating or swipe the card left for **Again**, down for **Hard**, right for **Good**, or up for **Easy**. The preview shows the rating and next interval. Let go when **Release to rate** appears, or drag back toward the center to cancel. On scrollable answers and custom templates, start from the grabber at the bottom of the card so you can still scroll the content.

## Where study behavior lives

Use [the TypeScript clients](src/collection.ts) for the editor, card browser, reviewer and shelf. They share one closed [OrbitStudy command set](../../packages/anki-core/src/study/mod.rs) across the Node and iOS builds. The collection owner serializes each command with incoming sync changes. It binds the private profile folder when opening the database. No JavaScript caller can supply a storage path, SQL or a backend method.

The core keeps the displayed card’s token, timer and dependencies together. A sync commit can expire the token even when the card number stays the same. The [private journal](../../packages/anki-core/src/study/history.rs) reads existing plain and compressed Time Machine batches. Only paired set membership goes into the outbox.

The [review screen](app/review.tsx) owns navigation and layout. [useReviewSession](src/use-review-session.ts) coordinates grading, undo, burial and retries. Watch controls use the same actions as the screen. [useHomeReview](src/use-home-review.ts) receives grades that already committed on the device and adopts the supplied turn without restarting its timer. See the [study flow tests](test/study-flows.test.ts) for widget recovery and swipe cancellation.

## Deck artwork

Tap the cover on a deck to customize it. The creation sheet and cover editor use the same choices as Mac from `packages/contracts/src/deck-art.ts`. The native renderer draws the desktop SVG paths locally, including separate compositions for miniatures and covers with text or symbols.

After changing the desktop art, run `node apps/desktop/test/cover-vectors.ts --write` from the workspace root with Chrome installed. Commit the updated `apps/mobile/assets/cover-vectors.json`, `apps/mobile/assets/deck-marks/` and `packages/ui/src/compact-covers.css`. The small default marks use the same simplified landscape paths as the full renderer. Running the command without `--write` checks the generated artwork as part of `pnpm test:mac`.

## Run locally

Use an Apple silicon Mac with Xcode, CocoaPods, Node 24, pnpm, protoc, and a rustup-managed toolchain compatible with [Orbit’s pinned Anki sources](../../docs/source-build.md). Install an iOS 18 or later simulator. From the workspace root run

```sh
rustup target add aarch64-apple-ios-sim aarch64-apple-ios
pnpm install
pnpm --filter @orbit/mobile ios
```

The first build generates the iOS project, installs pods and compiles the pinned Anki engine. Use a local native build because Expo Go lacks the OrbitAnki module. For an installed debug build, restart Metro with `pnpm --filter @orbit/mobile start`. Use `pnpm --filter @orbit/mobile ios --device` with a configured Apple development team for physical devices.

## React Compiler and screen tests

Expo enables React Compiler through `experiments.reactCompiler` in `app.json`. Run `pnpm --filter @orbit/mobile test:compiler` to export a production iOS bundle and check that Metro compiled representative screens. The check inspects readable JavaScript before Hermes bytecode generation.

Run `pnpm --filter @orbit/mobile test` after building `@orbit/anki-core` to exercise the same screens without compiler memoization. These tests use temporary collections and substitute host controls, navigation and platform services. Use a simulator or a device for native layout, gestures and camera behavior.

## Native boundaries

The [shared profile code](../../packages/anki-core/src/study/profile.rs)
creates the staged database, signs grants, checks rotation receipts, verifies
snapshot objects and installs files. Desktop and iOS publish through the same
[streaming writer](../../packages/anki-core/src/study/profile/objects.rs)
and use the same [media planner](../../packages/anki-core/src/media.rs)
to queue saved attachments before scanning for other changes.

The [installer](../../packages/anki-core/src/study/profile/install.rs)
owns an isolated backend until publication. It checks the relay receipt
before allowing recovery and checks both histories again before rotation.
The Expo module supplies private directories and credentials. JavaScript
receives a public plan and an opaque ID for that attempt.

When the Expo client reads an empty collection queue, the core watches for
the next committed packet. The module forwards that wake event alongside
table changes. A rolled-back save leaves the watch active.

Expo FileSystem reads the temporary invitation from the document picker,
the enrollment retry marker, the public plan and the sealed objects.
It cleans up disposable deck exports after
sharing. The native Keychain adapter keeps the existing service and account
IDs and uses insert-only writes during recovery. A locked device must never
be mistaken for a missing credential. The database key and owner signing seed
stay out of JavaScript. URLSession attaches the device token to approved
endpoints and rejects redirects. The final profile swap uses the platform’s
atomic directory exchange.

## Home data

The [shared Home query](../../packages/study-sync/src/home/query.ts) joins
the scheduler tree with saved covers, recent history and weekly counts.
[The study client](../../packages/study-sync/src/collection.ts) exposes the
deck tree, clock and bounded database reads. TypeScript builds the calendar boundaries and
assembles the screen. Each grade, undo or peer replay reaches the same
local commit feed, including while review covers the screen. A focused
screen also refreshes as time passes because a card can become due without
any database write.

## Widgets and Live Activities

Open Orbit once after installation. In the Home Screen widget gallery, search for **Orbit** and choose a layout.

| Widget           | Home Screen                                        | Lock Screen                   |
| ---------------- | -------------------------------------------------- | ----------------------------- |
| Study Queue      | Small, medium                                      | Circular, rectangular, inline |
| Active Review    | Large, extra large, extra large portrait on iOS 27 | —                             |
| Review Activity  | Small, medium                                      | Rectangular, inline           |
| Upcoming Reviews | Small, medium                                      | Rectangular                   |
| Study Overview   | Large, extra large on iPad                         | —                             |
| Quick Actions    | Small, medium                                      | —                             |

Add **Active Review** to your Home Screen, start a deck in Orbit and return to the Home Screen without closing the session. Tap **Show answer**, then **Again**, **Hard**, **Good** or **Easy** to save your rating and advance. Basic cards use native text. Orbit renders formatted cards, clozes, equations and diagrams on the phone and fits each side above the controls as a single image. Resume in Orbit for undo, typing, playback, missing media or cards that exceed the rendering limits. Card scripts do not run in the widget renderer. Available sizes depend on the device.

Active Review shares a protected snapshot of the current question with the widget, including the answer only once it’s revealed. The snapshot expires after an hour of inactivity and clears when the review ends. If iOS ends Orbit’s process, reopen the app and start a review. Deck names, scheduler tickets and the database stay in the app.

Tap the queue to open Today or Decks. Activity and Forecast open the corresponding chart in Statistics. Quick Actions also links to the note editor and Browse. The other widgets read local totals from the last collection refresh. At Anki’s next study day, open Orbit to recalculate the schedule. Their separate shared file contains counts, study time and day boundaries.

Starting a review with cards available starts a Live Activity when enabled in iOS. The Lock Screen and Dynamic Island show session progress. Grading and undo update the counts. Finishing the queue or leaving the review ends the activity.

The Expo plugin in `widgets/with-widgets.js` adds the SwiftUI extension at prebuild. For an existing generated project, run `pnpm exec expo prebuild --platform ios --no-clean` from `apps/mobile`, then rebuild the native app. For device builds, sign both `app.orbitflashcards.mobile` and `app.orbitflashcards.mobile.widgets` with the same team and enable the App Group `group.app.orbitflashcards.mobile` for both targets.

## Apple Watch

Orbit for watchOS 26 or later is a SwiftUI companion. Open Orbit on the paired
iPhone after installation. **Today** shows the number of cards ready to study.
The ring shows the proportions of new, learning and review cards. Turn the
Digital Crown for queue counts, answers and study time. If the iPhone is
unavailable, the watch can show the last totals until
Anki’s next study day. Only aggregate counts, time and dates use persistent
Watch Connectivity context.

- Choose **Study** and a top-level deck for a short review with your iPhone
  nearby. The number remaining appears below the clock. Scroll to the end
  of the question for **Show answer**, or use Double Tap on supported
  watches, then pick a rating. The iPhone saves the grade.
- Choose **Join review** to follow a review already open on iPhone. Revealing
  or rating on either device acts on the same presentation. For a card that
  needs the phone display, use **Remote** to control it from the watch.
- Choose **Remote → iPhone** for buttons alone, including on media cards.
  Leave the review open on iPhone. A rating always needs an explicit tap.
- For **Remote → iPad**, tap the watch icon in the iPad review toolbar,
  open the iPad remote on the watch, allow Bluetooth and approve the request
  on iPad. Keep the review in the foreground. Tap the icon again to stop.
  This connection uses Bluetooth LE directly. It sends a temporary turn ID
  and button states without card text, media or account data.

The watch never queues ratings for later delivery. If a connection drops,
reopen the deck to confirm the latest saved state. Remote presses use the
host review’s normal grading, undo and sync behavior.

Plain Basic cards use native text. For formatted cards the iPhone renders
Anki’s HTML and CSS with local images and fonts in an ephemeral WebKit view.
Only the requested side travels to the watch in small image fragments with
an accessibility label. Stock Image Occlusion masks are drawn from Anki’s
shape data. The snapshot is static, so interactive mask toggles are omitted.
Deck scripts and network resources are disabled. Use the host display for
audio, video, typed answers, script-based templates and MathJax. If media
is missing or the image exceeds the transfer limit, the watch offers no
rating for the incomplete card.

The [Expo plugin](watch/with-watch.js) embeds OrbitWatch in the iPhone app.
Install the watchOS SDK in Xcode, regenerate the native project and refresh
CocoaPods after adding the target or native source files.

```sh
cd apps/mobile
pnpm exec expo prebuild --platform ios --no-install
cd ios
pod install --no-repo-update
xcodebuild -project Orbit.xcodeproj -target OrbitWatch -sdk watchsimulator -configuration Debug build
```

For devices, sign `app.orbitflashcards.mobile.watchkitapp` with the same
team as Orbit. Use a paired phone and watch for Watch Connectivity and a
physical iPad and watch for Bluetooth. Check that a phone reveal updates
the watch, a watch rating advances both screens once, and Undo on the host
restores that answer. End the session and check that the remote can no
longer rate it.

## Study and transfer

Start with a note, import an Anki deck package from Files, or choose the optional six-card Astronomy deck. Use the plus button in Decks to add a note or deck. Enter `Languages::Italian` for a nested deck. Search accepts Anki search syntax, including `tag:marked`. Tap a suggestion to complete a search using deck names, tags, note types or card templates from your collection. Tap a token in the iOS search field to edit or remove the filter. Backspace also removes selected tokens. Orbit keeps up to 12 recent searches on the device. Focus an empty search and tap the trash icon to clear them.

The filter menu includes due, new, learning, review, marked, suspended and buried cards. Choose **Note types & templates** to preview a saved example or browse matching cards. Open a card to switch between Front, Back and Fields. Editing an existing note exposes its Anki HTML.

The default collection works without a sync server or account. Decks, notes, reviews and
progress are saved on this device. If you've paired a separate copy, choose
**+ → Orbit Sync → Original collection** and reopen Orbit to study locally again.
Switching collections keeps the two histories separate.

Each installation owns its own collection. Export a deck from desktop Orbit as an `.apkg`, transfer it to Files, and import on the phone. Choose whether to retain the schedule. Import skips existing notes. From a deck’s options, export a copy with media and scheduling through the iOS share sheet. Import and export transfer copies and do not reconcile review histories.

On `next`, choose **+ → Orbit Sync** to [pair a separate test copy](../sync/README.md#join-from-another-device)
with a private `join.orbit` invitation. Reopen Orbit to switch collections. Your regular
collection stays local. For [large media libraries](../sync/README.md#first-open-and-offline-media),
the database opens first. The library shows how many attachments are left. A separate
transfer actor prioritizes the current card while you study. Keep Orbit in the foreground
to finish before going offline. Interrupted transfers resume when the app is active again.

If a device restore leaves you without your paired key, keep the app installed.
Choose **+ → Orbit Sync** and follow the [Keychain recovery steps](../sync/README.md#recover-a-missing-ios-keychain-entry)
with a fresh invitation from the trusted owner. The saved queue stays on the device.

If older collection changes are unavailable, ask the owner for a fresh
[confirmed snapshot invitation](../sync/README.md#recover-an-offline-iphone-from-a-confirmed-snapshot).
Switch to **Original collection**, reopen Orbit, then choose **+ → Orbit Sync →
Recover from snapshot**. This sends pending edits even when paused. The
previous paired copy stays archived on the device.

If the owner has rotated the keys, switch to **Original collection** and reopen
Orbit first. Choose **+ → Orbit Sync → Switch to new keys** and follow the
[rotation instructions](../sync/README.md#switch-an-existing-ios-installation-to-new-keys).
The previous paired profile stays archived on your device.

Grades count immediately offline. If another device has already answered the
same turn, the session total updates after sync. The completion screen shows
how many answers are saved for comparison in Orbit Sync. The iOS app needs
a native rebuild when updating to this review and editor bridge.

If a Mac edit reaches the phone while a note is open, saving keeps changes to
separate fields. If both devices changed the same field, compare the saved
text with yours, pick **Keep my edit** or **Use saved version**, then save
again. Tags share one comparison because the editor uses one text input.
A changed deck name gets the same choice. If the deck was deleted, choose
another destination before adding a new note. Unsaved drafts live in the
open editor. They only enter the durable offline queue on a successful save.

The native module serializes collection access, renders cards and uses Anki for scheduling. Stock text cards use native reading views. Custom templates use an isolated WebView with scripting and remote resources disabled. Scripted decks, typed answers, MathJax and desktop add-ons are outside this version. New notes use Basic. Android is not configured.

## Study sets

In Browse or a deck’s card list, tap **Select**, check cards, and tap the selected count. Save a named set, add to another set, change suspension, or share through the iOS share sheet. **Share for study** suggests unsuspending the selection. **Export states** includes the current suspension decisions.

Tap **Study sets** to revisit a set, browse **Unsuspended today**, or open a Share Tools v1 `.ankipatch` or `.antipatch` from Files. Review proposed changes before applying them. Saving a set keeps its references without changing card states. On a paired collection, [Orbit sync](../sync/README.md) carries saved sets to your other devices, including edits made while offline. **Recently deleted** offers restore for 30 days. Unpaired sets, Time Machine and **Unsuspended today** stay on this device.

Open **Browse → Study sets → Time Machine** to compare card state, review counts and set membership recorded on this device. Search recorded values or combine filters such as `change:Reviews steps:>1` and `deck:Astronomy`. Time Machine keeps a separate list of recent searches. Tap **Dates** to choose local start and end dates and times. Tap a chart bar to narrow the interval. Expand a net change to see its steps in order. Choose **Whole card** to include other changes to that card in the period. Switch between net changes and individual events, then review the matching cards to save or share a selection. History is retained for up to 30 days and can be cleared independently of saved sets.

## Check

[Migration measurements](../../docs/sync-measurements.md#ios-relay-migration)
compare the original Swift driver with the shared Expo client. The host
and simulator exchange tests run the production TypeScript adapter on
[Node](../sync/test/swift-client.ts) and forward its native calls to the
[Swift test fixture](modules/orbit-anki/tests/ExpoClientFixture.swift).

```sh
pnpm --filter @orbit/mobile check
xcrun simctl list devices available
bash apps/mobile/test-engine.sh <simulator-udid>
```

On a Mac, `bash apps/mobile/test-swift-host.sh` runs the Swift collection
tests against the same Rust C entry points without starting a simulator.
The host build uses the macOS SDK and excludes iOS Live Activities.
Tests that need a pairing invitation or scheduling fixtures skip on a
standalone run. Use the [host exchange test](../sync/README.md#verify)
to supply both through temporary loopback servers. The Mac runner keeps
credentials in memory until the test process exits. Use the simulator for
the iOS runtime and Keychain with a signed test identity.

The isolated Swift package runs collection tests on the simulator with temporary databases. It exercises nested decks, search, note changes, grading, stale ratings, undo and deck package transfer. Generated native projects are ignored. Keep native changes in the local Expo module and the Expo configuration.

The isolated package excludes the Expo bridge. To check the bridge in an
existing generated iOS workspace, refresh CocoaPods after adding or renaming
Swift files. CocoaPods records the source list when it generates the project,
so an older workspace can miss files that the isolated tests already compile.

```sh
cd apps/mobile/ios
pod install --no-repo-update
xcodebuild -workspace Orbit.xcworkspace -scheme Orbit -configuration Debug \
  -destination 'id=<simulator-udid>' CODE_SIGNING_ALLOWED=NO build
```

For a manual [attachment recovery check](../../docs/sync-walkthrough.md#recovering-a-file-changed-outside-orbit),
open a paired library with a competing attachment edit and pause sync.
Open **Saved attachment versions**, save one version to Files and cancel
sharing the other. Check that the live card still shows its original
attachment and both versions remain available after reopening the library.

With transfers still paused, edit one of two notes that reference the
same image. Expand **Saved versions** below the field, choose the earlier
version and discard the draft. Check that both notes still use the same
image. Repeat the choice and save. Resume transfers and check that the
second device shows the recovered image on just the edited note.

## TestFlight releases

In GitHub Actions, run **Orbit TestFlight** on `main`. The manual workflow
builds the native test module, runs mobile tests, generates the Xcode
workspace, and archives the Release scheme on macOS. It verifies the signed
app, OrbitWidgets (including Live Activities), and OrbitWatch before upload.
Enter **What to Test** for external testers. The build number uses the workflow
run number and attempt (for example, `12.1`) across all three targets. Change the marketing version in `app.json` when
starting a new version.

Restrict the `testflight` environment to the `main` branch. Keep all signing
material in that environment and out of pull request workflows.

- `ASC_KEY_ID`, `ASC_ISSUER_ID` and `ASC_PRIVATE_KEY` (multiline PEM) authenticate
  automatic development provisioning, upload and TestFlight distribution.
  The key needs permission to submit builds for beta review.
- `IOS_DISTRIBUTION_P12` (base64) and `IOS_DISTRIBUTION_PASSWORD` supply the
  Apple Distribution identity. Only the upload step imports it into a temporary
  keychain.
- `IOS_APP_PROFILE`, `IOS_WIDGETS_PROFILE` and `IOS_WATCH_PROFILE` are base64
  App Store profiles for the host, widget and `app.orbitflashcards.mobile.watchkitapp`.
  Keep the shared App Group enabled for the host and widget. When renewing the
  certificate, regenerate all three profiles against the new identity and
  rotate the five distribution secrets together before the next release.

Before signing, `scripts/ci/testflight-symbols.sh` supplies missing device dSYMs
from Expo Camera's installed package and React Native and Hermes release archives
on Maven Central. On native dependency upgrades, verify the new release SHA-256
digests and update the pins. The script compares every arm64 UUID to the compiled
framework and checks for DWARF debug information before copying symbols.

After upload, check [Orbit Flashcards](https://appstoreconnect.apple.com/apps/6849827165/testflight)
for processing and confirm the build reaches Testing in Orbit Internal.
Orbit bundles standard AES-GCM via Rust's `ring` for sync. For current internal
builds outside France, Apple requires no encryption documentation upload.
`ios.infoPlist.ITSAppUsesNonExemptEncryption` is therefore false. Revisit
[Apple's documentation requirements](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption/)
and the archive check before changing encryption or distributing in France.

Orbit Internal receives builds automatically. After Apple processes the upload,
`scripts/ci/testflight.mjs` matches the iOS version and build number, sets the
English testing notes, adds the build to Orbit External and requests TestFlight
review when needed. Testers are notified after approval. This does not invite
new testers or submit a public App Store release.

If processing exceeds 30 minutes or review submission fails, check that exact
build in App Store Connect. Finish distribution there or rerun the script with
the same version in `app.json`, `ORBIT_BUILD`, `WHAT_TO_TEST` and the three ASC
credentials. Rerunning the entire workflow creates a new build. Older uploads
marked internal-only cannot be reassigned.
