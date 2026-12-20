# Orbit performance pass · December 19, 2026

## What changed

Opening Card Info used to populate a missing last-review timestamp on disk
for an unpaired profile. That write could invalidate the library, statistics,
sidebar and grid while navigating. The native build now derives the timestamp
in memory on all profiles. A regression test compares the complete card row
before and after the inspector and full statistics calls. The inspector also
skips the FSRS history calculation. Anki still reads the card's log, but only
the latest eight events and the total count go to the renderer.

The workspace starts its local read alongside the code download, displays
progress while it is pending, and subscribes directly to first publication.
The browser, deck builder and patch review load on demand. The profile owns the
outlook and the opening page's inspector. A revision change invalidates them.
Live frames and typed answers remain specific to each visit.

On iOS, the native table feed handles edits and one clock handles elapsed
time. Focus changes share a deadline, so rapid switches cannot delay a tick.
The unfiltered browser retains its primary-key cursor until a write or reset.
Filtered searches still release native cursors on blur. Home reuses unchanged
snapshot branches, and a weakly held index serves deck and artwork lookups.
Only bundled cover vectors share a bounded parse cache.

## First pass on local navigation

Compared with 711bb36 on the same Mac, using the production web renderer,
Chrome 159.0.8154.110, reduced motion, a 1360 × 900 viewport, a local API
and release collection engine. Each launch used a new browser and a fresh
copy of a generated 500-deck collection with 100,000 cards and 1,000,000
reviews. Both runs used frame polling. The timer waits for populated,
hit-testable content and a paint opportunity. Cold time begins at page
navigation, excluding process launch. The results are local samples and can
vary with machine load.

| Operation            | Samples per build | Baseline median | First pass median |
| -------------------- | ----------------: | --------------: | ----------------: |
| Cold library         |                 5 |        504.8 ms |          221.0 ms |
| First browser        |                 5 |        216.5 ms |          169.3 ms |
| First library return |                 5 |         33.5 ms |           46.0 ms |
| First Statistics     |                 5 |        139.1 ms |          105.8 ms |
| Submitted search     |                25 |        107.5 ms |           91.4 ms |
| Warm browser         |                60 |         42.0 ms |           46.6 ms |
| Warm library         |                60 |         26.7 ms |           28.1 ms |

Initial decoded JS fell from 1,392,730 to 1,010,083 bytes. For 12 round trips
and five searches the library went from six reads to one, the grid from 11 to
six, statistics from 16 to two and the sidebar catalog from five to one.
The warm medians were slower in this comparison. The browser p95 went from
68.2 to 66.3 ms and the library p95 from 32.3 to 38.1 ms.

### Interleaved verification

To check for changes in host load, I rebuilt 711bb36 separately and ran
four pairs of two-launch batches, reversing the order every pair. Both
builds used the updated timer. Only the baseline omitted the new assertions
on redundant reads, so its existing invalidations were measurable.

| Operation            |       Original |      Updated |
| -------------------- | -------------: | -----------: |
| Cold library         |       505.6 ms |     192.5 ms |
| First browser        |       216.6 ms |     131.8 ms |
| First Statistics     |       133.2 ms |      93.9 ms |
| First library return |        33.5 ms |      33.9 ms |
| Search               | 105.6–106.6 ms | 74.0–86.8 ms |
| Warm browser         |   41.1–42.1 ms | 39.4–46.4 ms |
| Warm library         |   25.3–27.2 ms | 27.7–28.8 ms |

Single figures are medians over eight launches. Ranges show the four
batch medians, each covering ten searches or 24 warm visits per destination.
Cold start, first opens and search improved consistently. The warm browser
results overlap, and the warm library return was modestly slower.

### Additional diagnostics

Separate Chrome runs with instrumentation enabled recorded zero collection
commits, six inspector requests including five searches and one long task
each. After garbage collection the 40 and 200 round-trip runs retained 17.18
and 17.94 MB of JS heap respectively, both with 2,413 DOM nodes, 925 listeners
and two documents. This checks for large retention trends over the sampled
interval. It cannot exclude a small leak. The 200-loop browser and library
p95s were 57.1 and 34.2 ms. The renderer spent 5.27 s in script and 4.60 s
recalculating styles cumulatively, including startup and search.

A short selector trace recorded 2.44 million match attempts over four
round trips and the initial route changes. The cost was spread across
selectors. The most expensive individual rule, the shared thin scrollbar
style, accounted for about 5% of measured selector time. The tracing
overhead was substantial, so these results only identify where work went.

A separate Electron tour visited Study sets, Time Machine, Note types, Collection
media, Collection tools, Backups, Sync, Settings, Statistics, Card browser and
Deck library three times. Each pass ended at 1,511 DOM nodes and 499 listeners.
The browser was the most expensive destination. The final visit requested
a new frame and face while reusing the grid, sidebar and inspector.

The rich review workload ran 40 turns per combination of local or stalled sync
and full or reduced motion. All 160 turns had feedback, with zero blank frames
and zero long tasks during the measured intervals. The note benchmark verified
1,000 saves with reopen per condition across local, healthy, offline, stalled,
lost-reply and reconnect runs. Reconnect was rerun separately after temporary
storage filled. Note timings during storage pressure are unsuitable for a
latency comparison.

## Warm navigation follow-up

The library regression had two parts. In a 24-loop comparison the original
renderer requested the overview 25 times and regularly showed its fallback
when the deck rows became usable. The first pass reused the overview and
returned with a populated chart. Removing chart paint alone saved very little.
React still had to reconnect effects, remeasure the table and recalculate
styles across the library on each switch. The old timer checked a deck row
and could finish before the overview was present.

On wide screens the library now keeps its measured layout. CSS skips the
inactive subtree and clips its box out of hit testing. Keyboard shortcuts,
dialogs and notice subscriptions follow the active destination. Compact
screens retain the previous hide and restore behavior. The Electron test
checks focus exclusion, search text and the deck under the pointer after a
round trip.

The browser was rebuilding the tree and grid even when the data was warm.
A CPU profile attributed 38% of non-idle samples to stacks through scrollTo,
including forced layout. In an intermediate allocation profile, per-item
context menus accounted for about 23% of sampled bytes including children.
The browser now uses one tree menu, shares immutable hierarchy indexes, and
reads an already loaded catalog synchronously. Native row controls avoid
per-cell subscriptions. Both tables budget overscan by height. The grid
skips redundant initial scrolling and checks pagination after layout, so a
hidden table cannot request an extra page during search.

### Renderer work

Using the first pass as the comparison, 32 instrumented visits per destination
gave the following medians. These samples isolate work in the renderer.
Checking the hit target from a mutation observer can force layout, and
collecting DevTools counters between clicks changes frame cadence.

| Metric                            | First pass | After UI changes |
| --------------------------------- | ---------: | ---------------: |
| Library click to hit-testable row |    14.1 ms |           6.6 ms |
| Library task time                 |    22.2 ms |          10.9 ms |
| Library style recalculations      |         25 |                2 |
| Browser click to hit-testable row |    28.2 ms |          22.5 ms |
| Browser task time                 |    42.2 ms |          36.7 ms |
| Browser style recalculations      |         89 |               38 |

Separate V8 profiles of those builds used three warm-up round trips.
Sampling every 150 µs over 40 trips produced 11,132 and 7,239 non-idle samples.
Heap sampling at a 16 KiB interval over 18 trips, including objects collected
by minor and major GC, estimated 154.6 MB and 92.4 MB allocated. These are
estimates of transient allocations. After forced GC in the 32-visit runs,
the JS heap occupied 17.1 MB and 15.6 MB respectively.

### Full card preview

The grid can be interactive well before a card appears. In the 32-visit
UI trial all library returns had a populated chart and none of the browser
returns had finished the preview at the row checkpoint. The native preview
call itself took a median 0.8 ms. Starting the face and frame URL reads while
React builds the grid still left a fresh sandbox loading the same seven
scripts and styles from loopback on every visit.

An experiment versioning just those assets looked faster on the clock.
Checking actual requests showed all 133 asset responses still transferred
bodies across 19 sandbox loads, totaling 10.2 MB. Server logging confirmed
recurring requests for the bridge script. The experiment was discarded.

Instead, after a preview finishes, the browser can prepare one empty sandbox
during idle time. It expires after 15 seconds. Mounting checks the authoritative
URL for the current profile and policy, moves the empty frame without a
reload, then opens a fresh message channel. Templates, media, typed input
and live card frames are never shared between visits. An immediate switch
can cancel the idle job. The fallback loads normally when atomic DOM moves
or idle callbacks are unavailable. This shifts startup work into idle time
and can load one unused frame at the end of a browsing session.

Each group below used 34 local round trips. The timer required a populated
chart or a finished card frame with the loading indicator gone, followed by
a paint opportunity. Clicks were spaced 120–136 ms apart after each sample
to vary their position in a 60 Hz refresh cycle.

| Destination          | First pass median / p95 |  UI changes only | UI and idle frame |
| -------------------- | ----------------------: | ---------------: | ----------------: |
| Library with outlook |          22.8 / 38.9 ms |   12.0 / 28.8 ms |    10.3 / 17.2 ms |
| Browser with preview |        128.2 / 157.5 ms | 117.3 / 174.1 ms |    71.6 / 95.2 ms |

Repeating the two endpoints in reverse order, again with 34 trips each,
gave 18.0 → 13.3 ms for the library and 116.8 → 87.0 ms for the browser.
The corresponding p95 times were 35.6 → 18.9 ms and 148.1 → 95.1 ms.
Both runs improved, with different absolute timings. These are local Chrome
samples. They do not measure display presentation, physical iOS performance
or network sync.

### Rapid switches

Without the dwell or the preview requirement, 40 back-to-back warm visits
gave the following results. Starting every click from a frame callback
makes the end time sensitive to refresh boundaries and work from the last
screen. Even with less CPU work and faster hit testing, the median library
frame checkpoint regressed by 1.6 ms. Its p95 improved by 2.8 ms.

| Destination | First pass median / p95 | Final median / p95 |
| ----------- | ----------------------: | -----------------: |
| Library row |          27.9 / 37.2 ms |     29.5 / 34.4 ms |
| Browser row |          44.6 / 65.6 ms |     38.9 / 56.5 ms |

### Where the remaining library time goes

The rapid test starts each warm click inside a frame callback. It waits for
a populated, hit-testable row and then deliberately waits one more callback.
As a control, changing a 20 × 20 button's color in the same harness took
33.3 ms at that checkpoint. The corresponding Chrome presentation event
arrived in 3.9 ms. The checkpoint includes the phase of the preceding
navigation and can obscure substantial changes in renderer work.

Separate diagnostic runs on the same large local collection measured elapsed
time from click through the end of the main frame containing the first paint
after activation, then matched Chrome's presentation event. The earlier
runs used the current navigation button as the activation signal. The current
harness additionally requires the expected row, since a button highlight can
precede content. These rapid runs allow the preview to finish later.

| Destination and build               | Trips | Main frame median / p95 | Chrome presentation median / p95 |
| ----------------------------------- | ----: | ----------------------: | -------------------------------: |
| Library, first pass                 |    32 |          16.2 / 18.8 ms |                   33.2 / 34.0 ms |
| Library, before isolating the queue |    32 |            7.1 / 9.3 ms |                   33.8 / 34.8 ms |
| Library, isolated queue             |    24 |            6.3 / 7.9 ms |                   34.0 / 34.8 ms |
| Browser, isolated queue             |    24 |          25.7 / 28.4 ms |                   44.7 / 48.3 ms |

Moving shortcut ownership and changing callbacks outside the memoized table
let unchanged rows skip sorting and reconciliation. The time to the active
library DOM fell from 3.3 to 2.6 ms. The small regression in the old timer
does not appear in library CPU work. The presentation delay is real in
headless Chrome. The compositor can still be processing the preceding
browser frame when the library finishes. A later, heavily loaded validation
run matched all 24 populated paints. Library main frame and presentation
medians rose to 14 and 35 ms, and browser medians to 40.1 and 60.6 ms.
No presentation in that validation run beat 16.67 ms.

For one frame at 60 Hz the entire path must fit in 16.67 ms, or 8.33 ms
at 120 Hz. Browser remount, virtual row measurement and synchronous layout
already exceed the 60 Hz budget before presentation. The next experiment
is to keep just the measured grid and its scroll container mounted for a
matching profile, query and revision. Selection, keyboard focus, observers,
preview sandbox and editor lifetime must remain isolated per visit. Measure
the idle cost and retained memory as well as the first displayed frame.
Recheck the compositor delay on a real display with paced input. Switching
routers or tuning V8 alone would leave this layout and display work intact.

### Verification after the library redesign

On 01871bd with the local performance changes, three new traces each
matched 32 clicks per destination through presentation. The paced runs
added 120–136 ms between switches. The settled run also required the
library outlook or the browser preview to be ready. Each row shows
median / p95 elapsed milliseconds from the click.

| Destination | Input and readiness |  Main frame | Chrome presentation |
| ----------- | ------------------- | ----------: | ------------------: |
| Library     | Rapid, row          |  7.4 / 11.3 |         31.7 / 33.3 |
| Library     | Paced, row          | 10.0 / 25.0 |         24.7 / 43.9 |
| Library     | Paced, settled      |  7.7 / 12.4 |         21.1 / 29.0 |
| Browser     | Rapid, row          | 28.4 / 33.2 |         47.6 / 53.5 |
| Browser     | Paced, row          | 30.4 / 58.0 |         50.7 / 88.0 |
| Browser     | Paced, settled      | 55.0 / 92.5 |         62.1 / 95.2 |

All 32 rapid library returns completed their main frame within 16.67 ms.
Across all three traces, none of the 192 switches reached presentation
within that budget. Pausing helped median library presentation even as
its main frame took longer, but the tail was worse. Each run used a fresh
browser, so the difference cannot be attributed entirely to pacing.
Browser row readiness alone already exceeded the budget before waiting
for preview. In a separate 34-visit paced and settled run without tracing,
the frame callback medians were 11.4 ms for Library and 65.0 ms for Browser.
Those callbacks cannot establish when pixels were displayed.

## iOS Simulator

On an iPhone 18 Pro simulator with a release native host and production Hermes
bundles, ten trips through Statistics, Browse and Decks took full Home reads
from 21 to one. Deck JSON fell from 2,898,063 characters to 138,003. The
unfiltered first page went from ten requests to one. This comparison isolates
the effect of changing focus refreshes after the preview and snapshot changes.

In a separate preview test, asking the bridge for four visible cards instead
of 60 reduced the median of 35 warm page calls from 1.078 to 0.176 ms and the
result from 5,139 to 378 characters. This measures the native page round trip
only. JavaScript frame intervals do not establish physical display latency.
The ordinary entry point was smoke-tested on an iPhone 17e simulator with a
synthetic grade and return to Decks. The simulator reused a local release
binary. A separate pairing host rebuilt the current native engine for the
simulator. It exchanged decks, edits, reviews, progress and media with a Mac
and matched stock Anki for FSRS, custom scheduling, filtered decks, preview
and day rollover. Over 1,000 grade and undo pairs after warmup, simulator
AnswerCard took 0.64 ms median and 1.50 ms p95. Undo took 0.59 ms median
and 1.38 ms p95. Each pair reproduced the reference scheduling snapshots.
These timings cover native calls with sync capture enabled and exclude
queue preparation, display and network work.

### Native tab timing

After merging the five-tab redesign (01871bd), I used the same iPhone 18 Pro
release simulator host with a new production Hermes bundle. These tests cover
the tab paths and exclude the new native review keyboard view. The collection
contained 500 decks, 100,000 cards and 1,000,000 reviews. Each run switched
tabs 30 times through Expo followed by 30 direct RN Screens selections on
the main thread. Dropping the first cycle leaves nine samples per tab and
path. The warm Expo visits made no calls to the eight instrumented readers.
Startup read the four-card preview separately from the first full Browse page.

A native sample showed UIKit traversing the view hierarchy during window and
inherited tint changes. The lists now detach clipped native cells while keeping
the React virtualization window. Browse also takes its pushed presentation
from the owning screen instead of subscribing to global route changes.

I varied only `removeClippedSubviews` in the same test bundle. The gallery
pair ran with the default first and the list pair with clipping first.
The table shows default → clipped medians in milliseconds. View counts
include the destination hierarchy after selection. The last column measures
time from direct native dispatch to the first display-link callback with the
destination attached to the window.

| Layout  | Tab        |      Views | Expo selection | Native selection | Native attachment |
| ------- | ---------- | ---------: | -------------: | ---------------: | ----------------: |
| Gallery | Decks      |  423 → 343 |    78.0 → 49.8 |      37.6 → 46.6 |       49.4 → 50.0 |
| Gallery | Browse     |  465 → 153 |    73.9 → 67.4 |      50.5 → 44.7 |       51.3 → 49.3 |
| Gallery | Statistics |  252 → 252 |    62.5 → 57.8 |      25.6 → 42.8 |       38.2 → 43.4 |
| List    | Decks      | 1097 → 189 |    97.6 → 71.6 |      52.3 → 28.3 |       53.6 → 49.5 |
| List    | Browse     |  465 → 153 |    77.4 → 68.6 |      33.6 → 24.1 |       34.7 → 28.8 |
| List    | Statistics |  252 → 252 |    67.1 → 63.4 |      25.6 → 21.9 |       27.3 → 23.2 |

Browse had 67% fewer attached views and the deck list had 83% fewer.
The gallery started with fewer views and lost 19%. All Expo medians fell,
but the direct native gallery selection took longer and even Statistics,
with an unchanged view count, varied between runs. Each configuration had
only one launch. The count reduction is reproducible across both Browse
runs. The timing differences are estimates, especially for the gallery.
No clipped warm Decks or Browse selection met 16.67 ms on either path.
Window attachment is an intermediate step before physical presentation.
Physical taps, iPad split views and ProMotion still need device verification.

Separate scroll checks moved the list, gallery and Browse off the first
screen and captured the destinations after repeated switches. Visible
rows stayed populated. The pinned gallery filters keep their transparent
container so content scrolls beneath the pills. The scroll runs included
user-origin events during replay and were excluded from the timing table.

## Reusing small deck landscapes on e49c9ec

The browser remounted the same landscape paths for each grid and sidebar
row. The sidebar virtualizer's initial scroll triggered layout of the whole
new workspace. Hiding the sidebar alone saved little. In separate 12-switch
Chrome traces, the first synchronous scroll averaged 11.4 ms before and
9.4 ms after reusing the small landscapes. The full browser still unmounts
on exit, including its card preview sandbox.

I alternated production bundles in Chrome 159 in baseline, updated, updated,
baseline order. Each fresh profile ran 32 rapid switches per destination
on the 500-deck fixture. These are the two run medians in milliseconds,
including the frame that painted a populated row.

| Destination | Stage        |    Baseline | Shared artwork |
| ----------- | ------------ | ----------: | -------------: |
| Browser     | DOM          | 21.2 / 21.3 |    17.8 / 17.8 |
| Browser     | Main frame   | 25.4 / 25.5 |    21.9 / 21.9 |
| Browser     | Presentation | 44.1 / 44.4 |    41.0 / 40.7 |
| Library     | DOM          |   2.6 / 2.5 |      3.1 / 3.1 |
| Library     | Main frame   |   6.3 / 6.2 |      7.2 / 7.2 |
| Library     | Presentation | 33.0 / 32.8 |    30.8 / 30.8 |

The library spent about 1 ms more through its main frame. Its main-frame
p95 stayed within 8.1 ms on both updated runs. Presentation improved in
both directions but still missed 16.67 ms. Rapid switches can overlap the
previous frame's presentation. These results do not predict physical tap
latency or time to a fully loaded preview. The CSS grew by 1.21 kB gzipped.

On the same release iPhone simulator host with fresh Hermes bundles, the
small default marks reduced attached views from 153 to 113 in Browse and
189 to 169 in the deck list. Separate scrolled screenshots showed populated
marks. With nine warm visits per tab, Expo acceptance medians moved from
69.0 to 66.9 ms in Browse and 75.1 to 76.2 ms in Decks. Direct Decks varied
from 33.9 to 52.1 ms. The lower view count did not deliver a reliable tab
latency improvement. These measurements exclude the new native extensions.

A separate instrumented run measured the synchronous RN Screens selection
write. Direct replay reached the write in about 0.1 ms, then spent 45.1 ms
inside it for Browse and 52.7 ms for Decks. Expo took 40.6 and 42.6 ms to
reach the write, then spent 28.5 and 33.5 ms inside it respectively. Each
number is a phase median. The write includes synchronous UIKit callbacks.
The warm Expo switches issued no instrumented collection reads. An improvement to route dispatch alone cannot meet the frame
budget on this simulator.

## Reproduction

Use the [navigation fixture](../apps/sync/test/navigation/profile.ts) and
the [build prerequisites](sync-measurements.md) for the release engine and app.
Run timing samples separately from diagnostic runs.

```sh
ORBIT_NAV_FRAMES=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=32 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_FRAMES=1 ORBIT_NAV_PACED=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=32 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_FRAMES=1 ORBIT_NAV_PACED=1 ORBIT_NAV_SETTLED=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=32 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_LAUNCHES=5 ORBIT_NAV_SAMPLES=12 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_TRACE=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=200 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_TRACE=1 ORBIT_NAV_STEPS=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=32 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_NAV_PACED=1 ORBIT_NAV_SETTLED=1 ORBIT_NAV_LAUNCHES=1 ORBIT_NAV_SAMPLES=34 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts
ORBIT_REVIEW_TURNS=40 ORBIT_REVIEW_RICH=1 node --test --test-name-pattern='review local|review stalled' apps/sync/benchmark-review.ts
node --test apps/sync/benchmark-note.ts
node apps/desktop/test/responsiveness.ts
```

The [iOS diagnostic entry](../apps/mobile/test/navigation-entry.js) is opt-in.
Use it as the Expo embed entry file for a separate release simulator app with
a generated collection. It navigates ten loops and records only command names,
timings, route names and character counts in Documents/orbit-navigation.json.
Check that the simulator stays foregrounded and that the report timestamp
belongs to the current run. Leave the normal app entry unchanged.

For native timing, compile [the observer](../apps/mobile/test/navigation-observer.m)
only in that disposable iPhone simulator target with ARC, UIKit, QuartzCore
and the header search path `apps/mobile/node_modules/react-native-screens/ios/tabs/host`.
Set `ORBIT_NAV_SIMULATOR=1` in the test launch environment. Optionally set
`ORBIT_NAV_PHASES=1` to time the RN Screens call to
`applySelectedScreenController:` in the simulator. The report pairs each
switch with its own write and splits time before and inside the call.
Keep the app in
the foreground without interacting until Documents/native.json is written.
The observer stops after the switches or 65 seconds. The report checks the
expected selection order and origins and rejects incomplete runs.

```sh
node apps/mobile/test/navigation-report.mjs "$DOCUMENTS/orbit-navigation.json" "$DOCUMENTS/native.json"
```

## December 20 follow-up

On the same local release build, compare the updated collection reads with
`2faa202b` using the navigation fixture of 500 decks, 100,000 cards and
1,000,000 reviews. All cards belong to Default. The deck numbers below
are for that large deck. These are warm medians in milliseconds. Each pair
used the same database, asserted equal results before timing and alternated
which implementation ran first.

| Operation                                         | Samples per version |  Before |  After |
| ------------------------------------------------- | ------------------: | ------: | -----: |
| Second page of 50 IDs from 100,000 review matches |                   9 |   18.27 |   7.32 |
| Seven-day report, all decks                       |                   5 |    9.15 |   6.54 |
| Seven-day report, Default                         |                   5 |   95.16 |  49.57 |
| Annual report, all decks                          |                   5 |  665.00 | 492.70 |
| Annual report, Default                            |                   5 | 1087.28 | 718.00 |
| SQL lookup of 60 portable references              |                   9 |   12.88 |  10.56 |
| SQL lookup of 10,000 portable references          |                   9 |   33.89 |  33.44 |

The search timing includes Anki matching and ID transfer. It excludes
face rendering. Anki still computes every match. Rust decodes the packed
IDs and sends only one page to the desktop owner. Mobile keeps its search
cursor in native memory as 64-bit integers. Both bridges still expose
decimal strings.

Reports exclude forecasting. A single grouped scan computes both history
and retention, preserving the separate eligibility rules. The reference
lookup comparison uses the database command bridge to isolate the join
order. Filtering notes first avoids probing a note for every card.
A collection without a GUID index still scans notes. The difference on
the large lookup was small enough to treat as inconclusive.

After building, run `node --test apps/sync/benchmark-collection.ts` to
measure current report, search and live table performance. It compares
paged search with the full matching IDs and checks report totals. Use
the navigation benchmark above for timings that include the renderer.

### Follow-up measurements for reports, grid pages and mobile lists

These warm medians in milliseconds compare the first pass above with the
follow-up changes. The report runs alternated versions and checked the
entire result for equality. The fixture places all 100,000 cards in
Default. Forecasting and grid retrievability were disabled.

| Operation                                  | Samples per version | First pass | Follow-up |
| ------------------------------------------ | ------------------: | ---------: | --------: |
| Annual report, all decks                   |                   5 |     448.70 |    237.49 |
| 50 cards without answers                   |                  31 |       1.97 |      0.84 |
| 50 cards with answers                      |                  31 |       1.96 |      1.08 |
| 50 notes without faces                     |                  31 |       0.61 |      0.16 |
| 50 notes with faces                        |                  31 |       1.79 |      1.02 |
| Append 500 mobile pages of 60 rows in Node |                   9 |       8.88 |      0.15 |

Broad reports now read each day by timestamp, avoiding the temporary
sort. Deck reports use the card index for scopes containing up to a fifth
of the collection. This cutoff is a heuristic. Redistributing cards by
ID across two decks and running three paired samples per size gave annual
medians of 35 to 22 ms at 1%, 104 to 96 ms at 10%, 207 to 203 ms at 25%
and 381 to 253 ms at 50%. Treat the 25% result as roughly even. Other
distributions of reviews per card can move the crossover.

Grid timings cover the second unfiltered page through the collection
owner, excluding HTTP and UI rendering. For plain cards without answers,
batching metadata and skipping redundant text processing reduced native
calls from 405 to 57. The mobile measurement isolates joining preloaded
pages and excludes native reads, layout and scrolling on a device.

### Frontend follow-up

Use `ORBIT_NAV_FINDER=1 ORBIT_NAV_LAUNCHES=3 ORBIT_NAV_SAMPLES=10 node --test --test-name-pattern='navigation local' apps/sync/benchmark-navigation.ts`
after the web build. This also opens the finder from its sidebar button,
waits for focus and results, searches for Default and closes the dialog.

On Chrome 159 with the large fixture, deferring the workspace finder,
new deck dialog and cover editor reduced initial decoded JavaScript from
1,028,019 to 950,418 bytes. Median first finder open was 39.4 ms before
and 38.9 ms after. A prototype that mounted a fresh Suspense boundary on
click took about 380 ms. The final version keeps the boundary mounted and
opens the dialog in a transition. Median populated library startup was
190 vs 193 ms and first card browser navigation was 125 vs 131 ms.
Three launches are insufficient to infer a speed change for either.
The benchmark clicks directly without hovering to preload the browser.
Across 30 warm visits the median browser navigation stayed near 35 ms.

Run `node --test apps/web/benchmark-frontend.ts` for data processing
without React, layout or network latency. On 100,000 timestamps, indexing
and building the 96 bars took 0.72 ms. A separate nine-run comparison
of 100 range edits took 49.94 ms with the prior full scan and 0.074 ms
with cumulative counts and a stable histogram. Both implementations
returned the same counts, step targets and bins. The index adds eight
bytes per timestamp plus one extra entry. Finding calendar markers went
from 32.57 to 0.022 ms by jumping between local days.

On 100,000 synthetic filenames a warm substring search went from 4.8
to 2.1 ms. Building lowercase keys on the first search cost about 5.5 ms
including filtering, compared with 5.1 ms before. The keys live as long
as the searched file list. Opening the default unfiltered view skips
lowercasing entirely.

The card and note grids now keep the virtualizer's row key callback stable
until the rows change. In a synthetic run of 100 scroll updates over
5,000 fixed-height items, the installed TanStack virtualizer called the
key function 500,000 times with a new callback per update and zero times
with the same callback after the initial measurement. This isolates the
virtualizer cache and excludes React and DOM work.

### Card browser and the 16 ms target

The wide layout now retains one untouched opening grid and its source tree
while the deck library is active. Both are inert and their content is hidden.
The browser releases its shortcuts, preview iframe and in-flight preview
requests. Returning starts a fresh preview. Interacting with the browser,
changing the collection revision, switching profiles or visiting another
screen drops the retained view. Compact layouts continue to remount.

These are production builds in headless Chrome 159 at 1360 × 900 with reduced
motion, 500 decks, 100,000 cards and one million reviews. Each row uses one
launch and 24 warm local switches. Use the frame commands above with
`ORBIT_NAV_SAMPLES=24`. Times are click-to-checkpoint median / p95 in ms.
The count uses strictly less than 16 ms, separately from the 60 Hz budget.
All runs matched all 24 presentations.

| Browser visit           | Populated DOM |  Main frame | Main under 16 ms | Presentation |
| ----------------------- | ------------: | ----------: | ---------------: | -----------: |
| Paced before reuse      |   39.2 / 45.0 | 45.5 / 52.1 |           0 / 24 |  68.1 / 75.7 |
| Paced with reuse        |   14.1 / 18.1 | 28.5 / 32.9 |           2 / 24 |  51.2 / 58.4 |
| Rapid with reuse        |     6.2 / 7.6 | 13.2 / 14.3 |          23 / 24 |  33.0 / 35.2 |
| Paced including preview |   33.9 / 36.7 | 50.6 / 57.3 |           0 / 24 |  57.6 / 63.6 |

The first three runs require a real card row. The last also waits for the
preview iframe and rendering indicator to settle. No browser presentation
was under 16 ms. The rapid and paced runs start at different points in the
refresh cycle. The faster rapid main frame does not predict display latency
after a pause. The first browser visit in the paced row test took 108 ms
at the hit-test plus following frame checkpoint.

Paced returns to the library regressed from 26.7 to 34.4 ms median
presentation. In a separate run, after forced garbage collection on
the library screen, releasing the retained view after 24 trips reduced
used JS heap from 13,365,172 to 11,166,252 bytes (about 2.1 MiB).
DOM node and listener counts were the same at trips 12 and 24. These
figures exclude native rendering memory.
