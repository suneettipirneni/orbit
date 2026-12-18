# Offline review measurements

December 14, 2026 · Apple M1 · macOS 27.2.1 arm64 · Node 24.22.3 · release native engine and Rust server

These are development measurements on one Mac. They cover the local scheduler,
storage, encrypted relay and production web reviewer. Physical mobile devices,
display scanout and actual WAN variability are unmeasured. Power mode was unrecorded. Each row
is one run. The figures below cannot establish the full [interaction budgets](sync-engine.md#budgets-to-test).

## Warm library and card browser

On December 15, the [navigation benchmark](../apps/sync/benchmark-navigation.ts)
ran the production web app in headless Chrome 159.0.8154.59 on the M1 above
at 1360 × 900 with reduced motion. The Mac was on AC power with a 60 Hz
main display. Headless Chrome does not measure physical display latency.
Each condition seeded a [library](../apps/sync/test/navigation/profile.ts) with 500 decks,
100,000 Basic cards in Default and 1,000,000 synthetic reviews. Each condition ran twice. Each launch opened a fresh copy in new browser
and collection processes and made 500 round trips after the first open and return. Warm figures pool 1,000 visits per
destination per condition. All times are milliseconds.

| Condition   | Library p50 / p95 / p99 | Browser p50 / p95 / p99 |
| ----------- | ----------------------: | ----------------------: |
| Local       |      29.7 / 33.1 / 34.7 |      37.7 / 56.3 / 59.1 |
| Healthy     |      29.7 / 32.5 / 34.6 |      37.1 / 57.3 / 58.8 |
| Offline     |      29.8 / 33.0 / 34.8 |      37.0 / 55.0 / 58.5 |
| Stalled     |      29.8 / 32.6 / 34.6 |      37.0 / 54.5 / 55.7 |
| Lost reply  |      29.6 / 32.1 / 34.4 |      37.1 / 55.2 / 58.3 |
| Reconnects  |      29.7 / 31.9 / 34.2 |      37.0 / 55.0 / 58.7 |
| Packet loss |      29.4 / 32.7 / 34.6 |      37.5 / 55.3 / 58.6 |

All seven conditions met the 100 ms warm navigation target on this Mac.
The largest p95 increase over local was 1.0 ms for the healthy browser.
These comparisons cover navigation only. They do not measure time spent
in individual sync tasks on the UI thread.

Each launch read the sidebar catalog once across the first visit, 500 returns
and the search visit. In an earlier four-condition comparison,
sharing that read reduced catalog requests from 502 to one per launch.
All fourteen launches here read the unfiltered opening grid once. The cached
catalog expires when the collection revision changes, including after an
edit in another tab.

The [timer](../apps/sync/test/navigation/timing.ts) starts at a DOM click
without hover preload. It checks the active destination, visible populated
row and a hit test at the row button center, then waits one more frame for
a paint opportunity. Inspector details and previews can continue loading.
This excludes hardware input and display scanout.

| Condition   |  Cold library | First browser |    Statistics | Search median |
| ----------- | ------------: | ------------: | ------------: | ------------: |
| Local       | 870.2 / 895.0 |  83.5 / 110.3 |   95.5 / 87.4 |          77.5 |
| Healthy     | 879.0 / 877.3 |  106.5 / 93.7 |   87.3 / 87.2 |          78.3 |
| Offline     | 881.2 / 893.7 | 108.5 / 109.4 |   86.3 / 87.9 |          74.8 |
| Stalled     | 893.9 / 889.4 | 107.0 / 106.2 |  87.7 / 100.0 |          79.3 |
| Lost reply  | 879.3 / 885.1 | 107.7 / 108.3 |   98.0 / 87.6 |          77.4 |
| Reconnects  | 876.5 / 893.1 | 105.0 / 106.6 |   87.0 / 87.5 |          78.1 |
| Packet loss | 888.3 / 895.4 | 116.7 / 112.7 | 101.9 / 133.3 |          78.4 |

Cold library starts at page navigation, excluding Chrome and API process
startup. The OS disk cache was left intact. Statistics ends when the Card
distributions control is enabled and hit-testable. Other charts may still be
loading. Search measures submission to a matching row for five distinct
quoted queries per launch, from `"Specimen 90001"` through `"Specimen 90005"`.
These smaller samples are exploratory.

Local runs issued no sync steps. Healthy runs observed successful exchanges
with a loopback Rust relay. Offline runs targeted a stopped relay and verified
failed exchanges. Stalled runs held both media and collection steps at the
API until measurement ended.

Two additional conditions use the [review proxy](../apps/sync/test/review-network.ts).
The lost-reply run starts with a single queued card flag change. The proxy adds
one second each way and discards the first successful upload response.
The test requires a retry with the same operation ID, one confirmed change
and an empty queue.

A separate [packet loss run](../apps/sync/test/lossy-relay.ts) routes relay
traffic through a temporary Docker Desktop container. Linux netem delays
each direction by one second and randomly drops packets with 5% probability.
The two launches recorded 38 packets sent and two dropped, then 40 sent
and one dropped. Both confirmed the queued flag and drained the outbox.
These are small traffic samples. TCP can recover a drop without the app
having to retry a request.

The reconnect run alternates four outages and four connected intervals
per launch, with 50 ms simulated round trips while online. Each reconnection
fires eight online events. The benchmark checks for a failed exchange in
each outage and a successful one in each connected interval. It switches
the connection between timed visits and leaves the local API reachable.
These runs leave actual WAN variability, large reconnect backlogs during
navigation, full motion and physical mobile devices unmeasured.

## Visible peer updates

The [peer benchmark](../apps/sync/benchmark-peer.ts) ran on one Apple M1 Mac
with macOS 27.2.1 and Node 24.21.0. A native author and a production React
workspace in headless Chrome opened separate copies of a [synthetic library](../apps/sync/test/peer-library.ts)
with 100,000 cards, 500 decks and 1,000,000 past reviews. Each row represents
a fresh launch and 500 sequential edits. The relay started with no backlog.
A [loopback proxy](../apps/sync/test/relay-latency.ts) delayed bytes by 25 ms
in each direction on both connections, including already waiting polls.

| Change and run |       p50 |       p95 |       p99 |   Slowest | Statistics requests |
| -------------- | --------: | --------: | --------: | --------: | ------------------: |
| Grade 1        | 115.12 ms | 116.48 ms | 117.31 ms | 130.31 ms |                 501 |
| Grade 2        | 115.12 ms | 117.07 ms | 133.70 ms | 174.00 ms |                 501 |
| Rename 1       | 113.42 ms | 114.94 ms | 115.40 ms | 125.89 ms |                   1 |
| Rename 2       | 113.40 ms | 115.08 ms | 115.60 ms | 130.52 ms |                   1 |

Timing starts on return from the author's synchronous native save. The same
monotonic clock stops after Chrome finds the exact new review count or deck
title visible inside the viewport on two successive animation frames. This
includes a paint opportunity and the automation reply. It excludes input,
the local save itself and physical display scanout. Both copies must reach
the same cursor with no pending edits or conflicts before the next sample.
Each grade targets a different card. The run compares the final review rows
and schedules on disk. Each rename targets the same deck with a unique name.

All runs requested the library 501 times including startup. In two ten-rename
pilot runs before [chart invalidation changed](../packages/collection/src/native/outlook-revision.ts),
the page also requested statistics 11 times per run. The new version requests
statistics at startup and reuses that result across renames. Grades still
refresh both results. See [reproduction steps](../apps/sync/README.md#live-peer-updates).

Power mode was unrecorded. This covers the healthy single-Mac path only.
Lossy links, simultaneous edits, mobile hardware, a real display and
background delivery need independent measurements.

## Cache retention during React transitions

The [Chrome test](../apps/sync/test/cache-transition.test.ts) uses a
[test-only React workspace](../apps/web/test/cache-transition.tsx) with the
real sync client, provider and live query hook. Each of 12 profiles starts on
page 0, then requests 128 pages in a burst. The most recent read pauses while
the original page stays visible. Every other profile closes during that pause.
Its final read resolves after another profile opens with the same keys.
The compiled workspace keeps one provider mounted and changes its client.
This checks that the provider resets the search state without requiring a
profile key on the provider in application code.

```text
16 recent keys             15 ready + 1 waiting
visible page outside cache  1 ready, still subscribed
                            -------------------------
while waiting              16 snapshots, 17 live handles
after navigation           16 cached + up to 1 previous React snapshot
after closing               0 snapshots, 0 live handles
```

Each snapshot has a 64 KiB payload. A weak reference allows the test to count
which snapshots survive a forced Chrome garbage collection without keeping
them alive itself. Before clearing the snapshot on eviction, 129 snapshots
survived the first completed transition. After the fix, each completed
transition retained 17 at most, or 1,088 KiB of test payloads. Returning to
the first page performed one fresh read. All 1,549 snapshots were collectible
after closing. The [client tests](../packages/sync-client/test/cache.test.js)
also exercise reverse completion order, live subscriptions and optimistic edits.

This measures retained query payloads for fixed-size pages. Browser process
memory, other application state, the size of individual results and the
number of simultaneously active consumers have separate costs. Run with
`ORBIT_SYNC_BROWSER=1 node --test apps/sync/test/cache-transition.test.ts`
on a machine with Chrome installed.

## Keyboard grading in Chrome

The [keyboard benchmark](../apps/sync/benchmark-review.ts) opened Default in
headless Chrome 159.0.8154.58, revealed each Basic card with Space and graded
Easy with 4. Each condition used a fresh profile with the same 27 prompts.
The local baseline had no replica. Offline runs stopped the server before
launch. Catch-up started with 10,000 encrypted edits to an unrelated note.
The fixture paced collection exchanges by 120 ms per call after the first
answer. The cursor was partway through the backlog at 14 of 16 reduced-motion
grades and 15 of 16 animated grades.

[Timing](../apps/sync/test/grade-timing.ts) starts on keydown. Feedback is the
first animation frame with the chosen button selected. Ready is the first
frame where the new question reports rendered and Show answer is enabled.
The final column samples once more after a paint opportunity. Times are in
milliseconds. Each row has 16 grades, so nearest-rank p95 equals the maximum.
Compare within a viewport. Normal motion includes a 120 ms press and release
window. The narrow run uses Chrome's reduced-motion setting.

| Viewport and motion | Replica    | Feedback p95 | Ready p50 | Ready p95 | Following frame p95 |
| ------------------- | ---------- | -----------: | --------: | --------: | ------------------: |
| 1100 × 740, normal  | Local only |         14.9 |     147.8 |     157.6 |               173.9 |
| 1100 × 740, normal  | Offline    |         15.4 |     148.4 |     154.4 |               168.8 |
| 1100 × 740, normal  | Catch-up   |         16.7 |     149.9 |     159.2 |               175.1 |
| 390 × 790, reduced  | Local only |         17.4 |      21.3 |      36.2 |                52.3 |
| 390 × 790, reduced  | Offline    |         15.9 |      22.1 |      33.0 |                47.9 |
| 390 × 790, reduced  | Catch-up   |         18.6 |      22.0 |      35.7 |                51.9 |

All 96 grades saved once. The harness checked each answer and the next question
against the seed. No turn needed a second face request or sampled a frame with
both the old answer gone and the new question unready. An earlier run sampled
one such frame during reduced-motion catch-up. These samples cannot prove
gap-free display or meet a one-frame feedback target on every device.

Before scheduler ticket revalidation and the shorter feedback window, the
animated catch-up run made 17 additional face requests in 16 grades and took
275.3 ms at p95 to enable the next question. With retry backoff preserved
through local writes, failed collection and media calls during the offline
runs fell from 19 to 4 (reduced) and 20 to 6 (normal). Jitter varies the counts.
The harness allows failed sync calls only in the deliberate outage.

### Pending change indicator

With the [shared backlog notice](../packages/sync-client/src/session/pending-notice.ts)
enabled, a second 96-grade run used the same six conditions. The next usable
question took 35.5 ms p95 locally, 36.1 ms offline and 35.1 ms while catching
up in the reduced-motion viewport. The corresponding normal-motion figures
were 158.9, 149.7 and 160.0 ms. Both catch-up runs sampled zero blank frames
and required no additional face requests. The queue still revalidated 8 times
during reduced-motion catch-up and 24 times with motion, despite all 10,000
remote edits targeting a different note. Both local-only runs made zero
extra queue requests.

### Review dependencies

After the local owner began checking the issued turn and reachable grade
undos on every committed batch, the same 96-grade run made **zero additional
queue or face requests**. Previously the two catch-up conditions made 32
additional queue requests combined. The benchmark now fails if either
request recurs. Each grade still checks the scheduler before committing.

| Viewport and motion | Replica    | Feedback p95 (ms) | Ready p50 (ms) | Ready p95 (ms) |
| ------------------- | ---------- | ----------------: | -------------: | -------------: |
| 1100 × 740, normal  | Local only |              14.4 |          148.3 |          158.9 |
| 1100 × 740, normal  | Offline    |              14.7 |          148.1 |          155.2 |
| 1100 × 740, normal  | Catch-up   |              16.5 |          150.0 |          158.7 |
| 390 × 790, reduced  | Local only |              15.4 |           20.7 |           36.2 |
| 390 × 790, reduced  | Offline    |              13.2 |           22.0 |           31.0 |
| 390 × 790, reduced  | Catch-up   |              15.1 |           24.6 |           32.3 |

The cursor was partway through the 10,000 edits for 14 of 16 reduced-motion
grades and 15 of 16 animated grades. All 96 samples showed rating feedback
and none captured a blank frame. With 16 grades per condition, p95 is the
slowest sample. The run demonstrates fewer requests on this workload. It
cannot establish a latency improvement across devices or for edits to the
active question. [Separate tests](../apps/sync/test/turn-preparation.test.ts)
check when a relevant edit must trigger another read.

### Session receipts

A repeat of the 96-grade run with [operation-aware receipts](../packages/anki-core/native/src/sync/review_receipts.rs)
recorded zero extra queue or face requests and zero sampled blank frames.
Each condition included 16 grades. All 96 showed feedback. The next usable
question took 33.4 ms p95 locally, 31.2 ms offline and 32.7 ms during catch-up
with reduced motion. With normal motion those figures were 157.2, 157.8
and 158.6 ms. During catch-up the first selected-button frame took 15.1 ms
p95 with reduced motion and 16.6 ms with normal motion. These timings cover
grading. [Summary tests](../apps/sync/test/summary-browser.test.ts) check
counts and undo after replay separately.

### Study during replay of grades in another deck

The Chrome keyboard benchmark also queues 10,000 answers from a previous
study day in Astronomy::Planets. The receiving device starts studying
Default before replay begins. Each incoming page waits 120 ms to keep
replay active during the run. This measures overlap with real scheduler
writes. Use the network benchmark below for total drain time.

Before the [deck check](../packages/anki-core/native/src/sync/review_scope.rs),
one reduced-motion run made six extra queue reads. Afterward both runs
made zero extra queue or face requests. [Integration tests](../apps/sync/test/review-scope.test.ts)
check that studying the affected parent or child still requires revalidation.

| Chrome on Mac      | Grades during replay | Feedback frame p95 | Next usable p95 | Sampled blank frames |
| ------------------ | -------------------: | -----------------: | --------------: | -------------------: |
| 390 × 790, reduced |             14 of 16 |            13.5 ms |         35.2 ms |                    2 |
| 1100 × 740, normal |             15 of 16 |            14.1 ms |        158.7 ms |                    0 |

Each run verified all 16 prompts, answers and local grades. At this sample
size p95 and p99 both equal the maximum. The reduced-motion run caught
two frames between the answer leaving and the question appearing. The release
matrix still requires longer runs and physical devices.

### Keeping the answer visible until the next question renders

The [handoff test](../apps/sync/test/review-handoff.test.ts) delays the new
sandbox's ready message by two animation frames. It checks that the previous
answer stays visible and inert, sends another grade key during each frame
and verifies exactly one grade. The reviewer releases the old answer on
readiness or after 150 ms so a stalled sandbox cannot cover an error.

The [frame sampler](../apps/sync/test/grade-timing.ts) now checks iframe
visibility, including CSS opacity. A usable question also requires removal
of the old answer and an enabled Show answer button. A Chrome run of 16
grades per condition recorded all 128 rating selections and zero sampled
blank frames, extra queue reads or fallback face requests.

| Condition    | Reduced feedback p95 | Reduced ready p95 | Normal feedback p95 | Normal ready p95 |
| ------------ | -------------------: | ----------------: | ------------------: | ---------------: |
| Local        |              16.9 ms |           34.2 ms |             16.1 ms |         156.9 ms |
| Offline      |              17.2 ms |           35.5 ms |             14.9 ms |         154.6 ms |
| Note replay  |              17.1 ms |           35.2 ms |             16.1 ms |         158.2 ms |
| Grade replay |              17.1 ms |           35.5 ms |             15.4 ms |         158.6 ms |

These animation-frame observations cannot prove every physical paint.
Several feedback samples exceeded 16.7 ms. The one-frame target remains open.

### Repeated keyboard grading across launches

On an Apple M1 Mac running macOS 27.2.1 and headless Chrome 159.0.8154.59,
each condition ran five fresh launches of 200 grades. The production web
bundle used a 390 × 790 viewport with reduced motion. The [runner](../apps/sync/benchmark-review.ts)
pools all 1,000 observations per condition before computing percentiles.
The healthy run delayed each direction of the loopback connection by 25 ms.

| Condition                 | Feedback p95 | Feedback p99 | Next usable p95 | Next usable p99 |
| ------------------------- | -----------: | -----------: | --------------: | --------------: |
| Local only                |      15.7 ms |      18.1 ms |         34.5 ms |         35.3 ms |
| Healthy relay             |      17.0 ms |      17.8 ms |         34.3 ms |         35.5 ms |
| Stalled endpoint          |      16.9 ms |      18.0 ms |         34.6 ms |         35.3 ms |
| 2 s RTT with a lost reply |      16.3 ms |      18.1 ms |         34.7 ms |         35.3 ms |
| Relay offline             |      17.1 ms |      18.1 ms |         34.7 ms |         35.5 ms |
| Repeated disconnects      |      16.9 ms |      17.9 ms |         34.5 ms |         35.5 ms |

The sampler observed all 6,000 selections, zero blank frames and no extra
queue or face requests. With the endpoint silent, all 1,000 grades stayed
in the local queue. In the [lost reply case](../apps/sync/test/review-network.ts)
the proxy delayed each direction by one second and discarded the first
successful grade response in each launch. Each retry carried the same ID.
The peer verified one Easy answer per card for both connected conditions
after the timed section. See the [large collection run](#from-grade-input-to-local-receipt) for random TCP loss.

For the [offline restart check](../apps/sync/test/review-restart.ts), the
relay was stopped for all 200 timed grades per launch. After closing the
page and collection worker, a fresh worker and browser context recovered
all 200 pending changes, the daily count and the next prompt while still
offline. The relay restarted with that card's answer visible. Across five
launches the peer received all 1,000 offline answers and five additional
answers submitted after reconnect, each exactly once. The reopened
collections matched on schedules, review history, content and versions.
These were clean worker restarts with the local HTTP bridge still available.
The restart and extra answer were outside the timed section.

The [reconnect test](../apps/sync/test/review-delivery.ts) cut the relay for
25 grades and restored it for 25 grades, four times per launch. Each recovery
sent eight browser online events together. All 500 offline grades were queued
at the expected boundaries. The reviewer caught up after each outage and
the second replica matched all 1,000 prompts with one Easy grade each.
Only relay traffic was interrupted. The local collection stayed available.
The waits for delivery between cycles are excluded from the frame timings.

The 1.3 ms difference in feedback
p95 leaves the healthy case just over a nominal 60 Hz frame. The 0.2 ms
difference in next-card p95 is too small to infer a speedup.

These results use small text collections. Headless animation frames do
not measure physical display refresh, and power mode was unavailable.
The large collection and physical-device workloads remain open.

### Keyboard grades during active replay

The reduced-motion setup above ran five fresh launches per workload with
240 grades each. Before each keypress, the runner sampled the local sync
position. The table includes only presses after at least one remote change
had arrived and before all 10,000 had been applied. Incoming pages were
paced at 1.8 seconds per page to sustain overlap. A keypress in this window
can fall between writes. Use the separate drain benchmark below to measure
how quickly the backlog clears.

| Workload                              |  During replay | Feedback p95 | Feedback p99 | Next usable p95 | Next usable p99 |
| ------------------------------------- | -------------: | -----------: | -----------: | --------------: | --------------: |
| 10,000 edits to a later note          | 1,075 of 1,200 |      17.6 ms |      18.3 ms |         34.3 ms |         35.2 ms |
| 10,000 grades in a separate deck tree | 1,074 of 1,200 |      14.0 ms |      17.8 ms |         35.3 ms |         35.9 ms |

All 2,400 selections appeared with zero sampled blank frames and no extra
queue or face requests. Before the [batch fix](../packages/anki-core/native/src/sync/group.rs)
one 16-grade run made a redundant queue request when a local receipt
arrived alongside a grade in a separate deck tree. A [two-card test](../apps/sync/test/review-scope.test.ts)
reproduced the same failure. The note-edit workload still exceeds the
nominal 16.7 ms feedback budget at p95.

After grading, the browser finished receiving pages without the artificial
delay. The [delivery check](../apps/sync/test/review-delivery.ts) verified
one Easy grade for each prompt on the other device. The runner then closed
the browser and collection owner, reopened the collection and compared
both replicas, including scheduling state, review history and sync versions.

### Reviewing a large collection during replay

The [large review workload](../apps/sync/test/review-library.ts) starts with
500 decks, 100,000 mature cards and a million past reviews. The last
historical answer is a week old. One card stays suspended so repeated
remote edits to that note never change a prompt under study. Grade replay
adds 10,000 cards in a separate deck tree with answers from two days ago.

On an Apple M1 Mac running macOS 27.2.1 and headless Chrome 159.0.8154.59,
each condition ran two fresh launches of 560 grades with the production
web bundle, a 390 × 790 viewport and reduced motion. Each launch started
from a copy of its condition's closed seed. The two replay rows count only
keypresses after the first remote change and before all 10,000 arrived.
The runner paced incoming pages at 4.2 seconds per call to keep replay
active throughout study. This run measures responsiveness during replay.
See the separate network benchmark below for drain times.

| Condition    | Samples | Feedback p95 | Feedback p99 | Next usable p95 | Next usable p99 |
| ------------ | ------: | -----------: | -----------: | --------------: | --------------: |
| Local only   |   1,120 |      13.6 ms |      15.5 ms |         34.1 ms |         35.6 ms |
| Note replay  |   1,048 |      13.5 ms |      14.7 ms |         34.7 ms |         39.1 ms |
| Grade replay |   1,049 |      12.5 ms |      15.6 ms |         35.3 ms |         41.0 ms |

Across all 3,360 grades, including those outside the replay window, Chrome
sampled every rating selection and zero blank frames. No extra queue or
face requests occurred. The largest difference in next-card p95 against
local study was 1.2 ms. The [peer check](../apps/sync/test/review-delivery.ts)
counted the million historical entries separately and matched every
new Easy grade to a distinct prompt. Schedules, content, review history
and versions matched after reopening both replay workloads.

The [offline restart test](../apps/sync/test/review-restart.test.ts)
also closed the browser page and worker after 200 mature reviews with
the relay stopped. Reopening recovered 200 pending answers and the next
prompt. The peer received those answers and one further grade submitted
after reconnect. This separate test does not contribute timing samples.

These are animation frame samples. Actual display refresh and power mode
were unavailable. The test uses plain text prompts and unrelated remote
changes. It leaves rich cards, physical devices and edits to the card on
screen outside these figures.

### Formatted answers with a local image

On December 15 the [large review workload](../apps/sync/test/review-library.ts)
ran on the M1 on AC power with the release relay and production web app.
Headless Chrome used reduced motion and a 390 × 790 viewport. Each launch
started with 1,001 due cards among the 100,000 cards and one million
historical reviews. Each due answer included about 18 KiB of bold text
and the same locally installed 460 × 84 lunar-phase PNG. The other
cards were outside the due queue. Each row pools two launches of 500
Easy grades. Values are p95 / p99 in milliseconds.

| Condition           | Reveal through image decode | Grade feedback frame | Local receipt | Next usable question |
| ------------------- | --------------------------: | -------------------: | ------------: | -------------------: |
| Local only          |                 65.9 / 77.6 |          16.2 / 17.6 |     4.4 / 6.2 |          34.7 / 35.4 |
| Healthy, 50 ms RTT  |                 68.3 / 79.9 |          15.4 / 17.6 |     4.9 / 7.3 |          34.4 / 35.5 |
| Offline             |                 66.7 / 83.3 |          16.0 / 17.4 |     4.8 / 6.7 |          34.4 / 35.5 |
| Lost reply, 2 s RTT |                 66.8 / 79.8 |          15.9 / 17.4 |     4.7 / 6.5 |          34.7 / 35.4 |

[Reveal timing](../apps/sync/test/review-run.ts) includes Playwright
dispatching Space, waiting for the Easy button and a visible image in
the card iframe, and awaiting the image's decode promise. It excludes
physical display latency. The next question is plain text. Each answer
matched its full expected text. Chrome sampled every grade selection,
zero blank frames and zero long tasks. The peer verified each paired grade.
The largest observed p95 increase over local study was 2.4 ms on reveal.

Each [offline restart](../apps/sync/test/review-restart.ts) recovered 500
queued grades and the next question before reconnecting. The peer also
received the extra grade after reconnect, outside the timed samples.
In each lost-reply launch, the [proxy](../apps/sync/test/review-network.ts)
dropped the first successful upload response after commit and observed a
retry with the same operation ID. The peer saw every grade exactly once.

These timings use a warm image. A [separate Chrome test](../apps/sync/test/review-media-browser.test.ts)
checks image and audio delivery during review. Cold download latency and
physical device performance remain unmeasured here.

### Storage during offline study

On December 15, the [restart tests](../apps/sync/test/review-restart.test.ts)
measured [collection storage](../apps/sync/test/review-storage.ts) on the
M1 before launching the owner and after it closed while still offline.
Both queues started empty. Each row is a separate run. Units are bytes.

| Collection                | Grades |     Before |      After |  Growth | Queued body bytes |
| ------------------------- | -----: | ---------: | ---------: | ------: | ----------------: |
| New cards                 |     20 |    315,392 |    327,680 |  12,288 |             9,836 |
| One million prior reviews |    200 | 94,101,504 | 94,326,784 | 225,280 |            96,950 |

Growth includes collection records, receipts and indexes. The SQLite
write-ahead log contributed zero bytes at both measurement points.
Queued body bytes are the lengths of stored encrypted text, already
inside the database. File growth depends on reusable SQLite pages.
These figures exclude media and temporary files and cannot predict
peak space or network traffic. Each run verified one pending packet
per grade, resumed offline and delivered every grade after reconnect.

### From grade input to local receipt

A second run of the large collection above added a [receipt timer](../apps/sync/test/grade-receipts.ts)
and a [browser long task observer](../apps/sync/test/review-tasks.ts). Each
condition used two launches of 560 Easy grades. The first seven rows include
all grades. The last two include only grades while the cursor was partway
through the 10,000 remote changes. All times are in milliseconds.

| Condition            | Samples | Receipt p95 | Receipt p99 | Worker round trip p95 | Feedback frame p95 | Next usable p95 |
| -------------------- | ------: | ----------: | ----------: | --------------------: | -----------------: | --------------: |
| Local only           |   1,120 |         4.5 |        11.4 |                   2.6 |               13.6 |            33.8 |
| Healthy, 50 ms RTT   |   1,120 |         4.8 |        11.5 |                   2.9 |               13.5 |            34.5 |
| Silent endpoint      |   1,120 |         4.7 |        13.7 |                   2.8 |               13.7 |            34.3 |
| Repeated disconnects |   1,120 |         4.8 |        11.0 |                   2.9 |               13.2 |            34.5 |
| 2 s RTT, lost reply  |   1,120 |         4.7 |         9.7 |                   2.8 |               13.5 |            34.4 |
| 2 s RTT, packet loss |   1,120 |         4.9 |        10.4 |                   2.9 |               13.2 |            34.7 |
| Offline              |   1,120 |         4.7 |        12.8 |                   2.9 |               13.5 |            34.2 |
| Note replay          |   1,046 |         4.6 |         8.7 |                   2.6 |               13.7 |            34.6 |
| Grade replay         |   1,049 |         5.0 |        11.2 |                   2.9 |               12.5 |            35.2 |

The receipt clock starts on the test host just before Playwright sends
the key. It stops on that same host when the worker returns the committed
grade, before the next card is prepared. This bounds the time from browser
input to local commit, including automation overhead. Worker round trip
measures the portion spent waiting on the collection owner. Feedback and
next-card times start on Chrome's own keydown clock.

Each sample required a distinct ticket and one matching grade reply.
Paired grades also required an operation ID. The largest receipt p95
increase over local study was 0.5 ms. The slowest individual receipt
took 35.2 ms during grade replay. The [offline restart check](../apps/sync/test/review-restart.ts)
verified all 560 pending grades after each restart, then verified the
extra answer after reconnect separately. These tests cover process
restarts. They do not simulate sudden power loss.

The separate packet loss run used the same [Linux network simulator](../apps/sync/test/lossy-relay.ts)
as navigation. Before the final drain, it reported 305 packets sent and
10 dropped in one launch, then 307 sent and 20 dropped in the other.
Feedback p99 was 15.0 ms and next-card p99 was 35.9 ms. The reviewer
stayed on the impaired link through delivery. The test allowed up to
180 seconds for verification without changing client timeouts. A direct
peer verified one Easy grade per prompt and a million earlier reviews
in each launch.

Across all 10,080 timed grades, Chrome reported no long tasks during the
study loops and sampled all selections with zero blank frames. The
[observer test](../apps/sync/test/review-tasks.test.ts) separately
detected an intentional 80 ms stall. This covers tasks visible to
Chrome's page observer, which cannot establish physical display timing
or measure a native UI thread.

## Catch-up during study

### Grading during a bandwidth-limited reconnect

On an Apple M1 Mac running macOS 27.2.1 and headless Chrome 159.0.8154.59,
the [production web reviewer](../apps/sync/README.md#keyboard-grading-during-a-bandwidth-limited-reconnect)
ran 17 fresh launches of 130 keyboard grades each at 390 × 790 with reduced
motion. Each launch replayed 10,000 edits to a later note. The proxy added
50 ms RTT and limited traffic to 20 Mbps per direction across all sockets.
There was no artificial pause between pages.

From release on the first answer, the first committed page took 158–173 ms
and the original backlog drained in 5.489–5.529 s. The table covers the
1,229 presses after the first applied page and before the last backlog page.

| Measurement during replay          |     p95 |     p99 |
| ---------------------------------- | ------: | ------: |
| Keydown to visible selection frame | 16.0 ms | 17.4 ms |
| Dispatch to local grade receipt    |  5.7 ms |  8.2 ms |
| Keydown to usable next question    | 34.5 ms | 35.4 ms |

Chrome sampled all 2,210 selections with zero blank frames or observed long
tasks. The peer received each grade exactly once. Reopening the reviewer
confirmed matching content, schedules, history and versions. The drain timer
excludes final delivery of new grades. This small collection run measures
browser frames, with power mode and physical display timing unavailable.
The physical iPhone and iPad checks remain open.

### Native replay throughput

The [backlog benchmark](../apps/sync/benchmark-backlog.ts) queued 10,000 answers
to separate cards, then measured the author and a second device sequentially.
Each leg paid a simulated 25 ms plus transfer time at 20 Mbps. Each client kept
grading and undoing on a different card at approximately 100 ms intervals.
The times below end at the original backlog's last cursor. The test then drained
the extra grades and undos and checked all cards, notes, decks, review rows and
resource versions for equality. All three runs passed with zero conflicts.

| Transfer and SQLite checkpoint interval | Author upload | Author catch-up | Peer download | Peer catch-up | Native apply p95, author / peer |
| --------------------------------------- | ------------: | --------------: | ------------: | ------------: | ------------------------------: |
| Hex, 1,000 pages                        |      18.72 MB |         14.18 s |      19.08 MB |       13.34 s |                  8.99 / 4.12 ms |
| Base64, 1,000 pages                     |      12.69 MB |         11.70 s |      13.00 MB |       11.00 s |                  8.96 / 4.36 ms |
| Base64, 3,072 pages                     |      12.69 MB |         11.56 s |      13.00 MB |       10.87 s |                  3.43 / 3.24 ms |

The first two runs use the same relay build and negotiated 256-entry window.
The third changes the native checkpoint interval. MB counts serialized request
or response bodies in the direction shown, including JSON framing. The author
and peer processed their first pages in 143 and 277 ms in the third run.

The larger interval reduces checkpoint frequency and allows more disk usage.
In the third run 23 of 919 author calls and 17 of 1,049 peer calls exceeded
4 ms. The longest were 16.36 and 14.55 ms. Native grade saves took 1.31 and
1.48 ms at p95. Measured from the scheduled timer deadline through lookup
and save, grade p95 was 7.80 and 9.54 ms. These native timings exclude rendering.

### Ordered upload overlap

A separate pair of [reconnect runs](../apps/sync/README.md#reconnect-benchmark)
used the same 10,000-card review backlog, a simulated 50 ms round trip and
20 Mbps per request. Both kept read-ahead enabled. The serial run set
`ORBIT_SYNC_SERIAL_UPLOAD=1`. The default let the author send one more
batch during local replay once the server had ordered the previous batch.

| Author measurement                         |  Serial | Overlap |
| ------------------------------------------ | ------: | ------: |
| Replay through the original 10,000 grades  | 11.47 s |  8.49 s |
| Drain including new grades and undos       | 11.63 s |  8.57 s |
| New grade timer deadline through save, p95 | 3.72 ms | 6.63 ms |
| Native grade save alone, p95               | 1.20 ms | 1.00 ms |
| Local save to server storage response, p95 | 10.77 s |  7.90 s |

Both runs took 40 steps through the original checkpoint. The faster run
left time for 82 new grades, compared with 111 in the serial run. Each
grade joined the back of the durable queue. At the original checkpoint
24 new grades had received server responses in each run. The receipt
percentile includes those still waiting at that point. Local interaction
timing excludes React and painting. The longer timer delay with overlap
warrants checking on mobile hardware.

### Packed reviews

Two runs on the same Mac used `ORBIT_SYNC_REVIEW_CACHE=1` with 10,000
offline answers, 50 ms round trips, 20 Mbps per request and the default
upload overlap. Each receiving card had a timestamp cached by an earlier
statistics read. Both replicas converged with zero conflicts. These are
individual runs on disposable profiles. Timing varies with local load.

| Measurement                                      | JSON rows (`effe183`) | Packed reviews |
| ------------------------------------------------ | --------------------: | -------------: |
| Author upload through original checkpoint        |              12.78 MB |        5.12 MB |
| Peer download through original checkpoint        |              13.25 MB |        5.50 MB |
| Author catch-up                                  |                8.48 s |         4.96 s |
| Peer catch-up                                    |                8.10 s |         4.67 s |
| New grade save to server response on author, p95 |                7.90 s |         4.61 s |
| Native save p95, author / peer                   |        0.90 / 1.09 ms | 0.64 / 0.58 ms |
| Timer deadline through save p95, author / peer   |        7.96 / 3.96 ms | 2.98 / 5.65 ms |

Both runs took 40 steps per replica. The author made 82 additional grades
during the JSON run and 48 in the shorter packed run. Upload volume includes
the extra work sent by the original checkpoint. The [format comparison](../apps/sync/test/review-format.test.ts)
uses identical scheduler rows for both formats. A nested-deck grade used
642 bytes of hex in the outbox, down from 1,728. An undo used 646.
A new grade still waits behind older work for its server response.
Local study continues throughout. The receiving timer delay increased in
this sample despite faster native saves. These timings exclude rendering.

### Checking collection history during reconnect

With [history checks](sync-walkthrough.md#5-what-if-the-server-lost-a-change-while-i-was-away)
enabled, one `ORBIT_SYNC_REVIEW_CACHE=1` run replayed 10,000 answers over a
simulated 50 ms round trip at 20 Mbps. Both copies ended with identical cards,
decks and review history. Each column measures a separate catch-up on the same Mac.

| Measurement                            |  Author | Receiving copy |
| -------------------------------------- | ------: | -------------: |
| Replay through the original backlog    |  4.96 s |         4.67 s |
| Additional grades during replay        |      48 |             45 |
| Native save alone, p95                 | 0.61 ms |        0.64 ms |
| Timer deadline through local save, p95 | 3.09 ms |        5.18 ms |
| Local save through server reply, p95   |  4.61 s |         169 ms |

The author's new grades queued behind the original uploads. Local grading
could finish seconds before the server replied. The benchmark checks that
each live grade eventually received a reply, including those still in the
queue when the original backlog finished. These timings exclude rendering
and do not isolate the cost of hashing from variation between runs.

## iOS relay migration

Before retiring the Swift relay driver, we compared it with the
[Expo client](../packages/sync-client/src/expo/index.ts) over loopback HTTP.
Each run opened a fresh copy of the same encrypted queue. We measured from
the first transfer after the local status read until the queue drained.
The collection workload created one deck and renamed it 1,023 times. The
media workload used eight 128 KiB files. A synthetic relay echoed collection
decisions and returned full media packets. Both drivers produced matching
ordered packet IDs, ciphertext hashes, request counts, byte totals and final
cursors, with empty queues and zero conflicts.

We discarded a warm-up pair and alternated run order. We used Release Hermes on an iPhone 17 simulator running iOS 27.2, with nine measured
pairs per workload. Times are medians with the observed range in parentheses.

| Workload                |    Swift (ms) |     Expo (ms) | POSTs | Request body bytes |
| ----------------------- | ------------: | ------------: | ----: | -----------------: |
| 1,024 collection edits  | 382 (217–736) | 417 (236–805) |     5 |            399,859 |
| 1 MiB media, 16 packets | 407 (349–547) | 429 (346–793) |    17 |          1,487,153 |

These measurements predate the move from Swift packet conversion to the
[shared packet codec](../packages/sync-client/src/relay/binary-codec.ts) backed by Nitro Buffer on iOS. They describe the
migration baseline. All correctness checks passed. The host was under heavy load and swapping.
The difference between medians was smaller than the within-driver variation
for both workloads. Repeat on a quiet machine before using these numbers
for a performance budget.

A separate Release Hermes check on an iPhone 17 simulator measured the new
Nitro Buffer adapter alone. The median was 22 ms for a 1 MiB round trip
from hex to Base64 and back (16 × 64 KiB, one warmup, five measured runs,
17–35 ms). Every packet matched the original. This excludes storage,
encryption, HTTP and replay.

## Ordinary note saves

On December 15 the [note benchmark](../apps/sync/benchmark-note.ts) used
the [navigation fixture](../apps/sync/test/navigation/profile.ts) with
500 decks, 100,000 cards and one million reviews. Each condition started
with the same closed seed. Two successive workspace processes changed the
answers of 500 distinct Basic notes each. The second process inherited
the first process's local queue. All conditions paused 10 ms between saves.

The [timer](../apps/sync/test/note-save/session.ts) starts immediately
before the shared client's mutation and stops when the workspace process
returns its local result. It includes IPC, checking the editor revision,
saving the note and, when paired, sealing the change and recording its
retry ticket. Draft preparation, UI rendering and peer delivery are outside
the timer. Times are in milliseconds across both launches.

| Condition                             |   p50 |   p95 |   p99 | Slowest |
| ------------------------------------- | ----: | ----: | ----: | ------: |
| Local only                            | 3.253 | 4.111 | 4.594 |  10.226 |
| Healthy loopback                      | 2.828 | 3.590 | 4.051 |  12.271 |
| Offline                               | 3.647 | 4.273 | 4.963 |   9.014 |
| Stalled                               | 3.681 | 4.453 | 5.056 |  12.939 |
| Two-second round trip with lost reply | 3.647 | 4.344 | 5.232 |  13.735 |
| Two-second round trip with 5% loss    | 3.774 | 4.612 | 5.462 |   8.544 |
| Repeated reconnects                   | 3.430 | 4.917 | 6.498 |  16.010 |

All seven conditions stayed within the 30 ms p95 and 75 ms p99 save
budgets on this Mac. Repeated reconnects had the highest p95, 0.806 ms
above local only. The faster healthy result comes from one run in a
fixed order. It does not establish a speedup from enabling sync.

The [fault proxy](../apps/sync/test/review-network.ts) held requests
open without replying in the stalled condition. In the slow condition it
added one second each way and dropped the first successful upload reply.
The proxy required a retry with the same operation ID. The reconnect
condition alternated disconnected and connected periods every 50 edits
with a 50 ms round trip while online. The offline condition stopped the
relay before the first save. The separate packet loss run recorded 45
packets sent and one dropped. At process exit 499 edits were pending
after the first batch and 999 after the second. The direct link below
completed delivery.

After each process exited, the [restart check](../apps/sync/test/note-save/drafts.ts)
reopened the database and verified every edited field and, for paired
profiles, every local command receipt. The local-only profile saved the
fields without creating sync receipts. After restoring a direct link, a
second collection replayed the changes. Both paired copies had to reach
exactly 1,000 ordered changes with no pending work or conflicts. Only the
author could look up the original command receipts. This tests process
restart and peer convergence. Hardware power loss, rich notes with media
and physical mobile devices remain separate checks.

A follow-up local-only run with [temporary receipt recovery](sync-walkthrough.md#what-if-i-never-turn-on-sync)
enabled measured 3.280 ms p50, 4.215 ms p95 and 4.749 ms p99 across
another 1,000 edits and two owner processes. Both restarts preserved the
fields and dropped the temporary tickets. This run used the same 10 ms
spacing and made zero exchange attempts.

## Cost of a grade

### Direct comparison with unmodified Anki

On December 15, the [stock comparison](../apps/sync/benchmark-stock.ts)
ran three times on the M1 with Node 24.22.3 and the unmodified Anki
26.09.4 Python wheel. Each fresh process created one Basic card with FSRS
enabled, copied the closed database and ran stock, local and paired offline
in that order. After one warmup, each path graded Easy and undid the grade
1,000 times. Ranges show the lowest and highest per-run percentiles in ms.

| Native call path       |   Grade p95 |   Grade p99 |    Undo p95 |    Undo p99 |
| ---------------------- | ----------: | ----------: | ----------: | ----------: |
| Stock Anki via Python  | 0.128–0.140 | 0.142–0.190 | 0.131–0.141 | 0.192–0.219 |
| Orbit local via Node   | 0.145–0.153 | 0.159–0.172 | 0.137–0.144 | 0.205–0.221 |
| Orbit offline via Node | 0.275–0.284 | 0.304–0.314 | 0.254–0.266 | 0.285–0.310 |

The timers cover the answer and undo calls, including each language's
bridge. Queue lookup, answer preparation, result checks and rendering fall
outside the timers. Comparing the two Node modes isolates the additional
work of offline capture more closely than comparing across languages.
The grade p95 difference between those modes was 0.122–0.139 ms per run.

Each scheduler independently computed the next state using the same tap
timestamp and 1,280 ms reading duration. Every grade and undo matched the
[reference projection](../apps/sync/test/scheduling/comparison.ts) of card
state, review log and deck totals. The offline copy retained 2,002 packets
including warmup. This one-card loop measures command cost under a growing
queue. See the larger workload below for command receipts and UI scheduling.

#### Swift bridge on macOS

On December 15, the [Swift host](../apps/sync/test/swift-host.test.ts)
ran three times on an Apple M1 running macOS 27.2.1 with Swift 6.4.4.
The release build used the mobile collection actor and its
[Rust C entry points](../packages/anki-core/native/src/ios.rs). Each run
started with fresh paired and stock copies of the same FSRS card.
The [Swift benchmark](../apps/mobile/modules/orbit-anki/tests/SchedulingBenchmark.swift)
measured one warmup followed by 1,000 grade and undo cycles using the same
timing boundaries as Node. The stock Anki 26.09.4 wheel ran separately
after Swift. Ranges show per-run percentiles in milliseconds.

| Native call path        |     Grade p95 |     Grade p99 |      Undo p95 |      Undo p99 |
| ----------------------- | ------------: | ------------: | ------------: | ------------: |
| Stock Anki via Python   | 0.1175–0.1393 | 0.1420–0.1563 | 0.1313–0.1402 | 0.1949–0.2002 |
| Orbit offline via Swift | 0.2795–0.3010 | 0.3050–0.3287 | 0.2555–0.2718 | 0.2720–0.3224 |

Every cycle matched the stock schedule, review history and daily deck
totals. Swift verified 2,002 queued packets per run including warmup.
The [comparison](../apps/sync/test/scheduling/swift.ts) also checked
ordered grade and undo replay for FSRS, filtered study, preview, day
rollover and a custom scheduling rule. For the first four, it compared
a direct Swift answer with a fresh stock run using that answer's own
timestamp and duration. The custom rule ran only on the sender.

These are native bridge timings on macOS. The run excluded pairing,
Keychain operations, UI rendering and network latency. Simulator and
physical iPhone and iPad performance remain separate checks.

### Mobile collection receipts on Mac

On December 15 the [release Swift host](../apps/sync/benchmark-mobile.ts)
ran the mobile collection actor on an Apple M1 running macOS 27.2.1 on AC
power. Each launch created a 500-deck, 100,000-card database with one
million historical reviews and copied it for both modes. Each row covers
1,000 Easy grades followed by 1,000 edits to the graded answers. This
keeps note edits from interrupting the warm review queue. Values are milliseconds.

| Launch | Profile        | Grade p95 / p99 | Grade through next HTML p95 / p99 | Note save p95 / p99 |
| ------ | -------------- | --------------: | --------------------------------: | ------------------: |
| 1      | Local only     |    0.70 / 15.55 |                      1.01 / 15.85 |         6.36 / 7.13 |
| 1      | Paired offline |     0.90 / 4.50 |                       1.32 / 4.93 |         6.74 / 7.48 |
| 2      | Local only     |    0.73 / 12.12 |                      1.03 / 12.43 |         6.47 / 7.14 |
| 2      | Paired offline |     0.88 / 1.08 |                       1.28 / 1.58 |         6.81 / 7.31 |

The next-question interval includes the grade. It ends when Swift returns
the next card with rendered question HTML. Both launches ran local first.
The higher local p99 on both launches warrants caution when comparing tails.

The [test](../apps/mobile/modules/orbit-anki/tests/MobileReceiptTests.swift)
timed the Swift grade and save calls, including command receipts. After
closing and reopening each database, it matched all 1,000 answer texts to
the original graded card IDs. The paired profile had 2,000 pending operations.
The local profile had no outbox table.

This measures the collection actor. The React Native bridge, display,
network activity and physical device storage are outside the timing window.
Repeat the [device run](../apps/sync/README.md#mobile-grade-and-note-timings)
on a physical iPhone and iPad before evaluating mobile budgets.

### Scheduler and durable command receipts

The updated [local benchmark](../apps/sync/benchmark.ts) ran on the same M1
with Node 24.21.0. Each case grades and undoes a queued card 1,000 times in a
100,000-card collection with 500 decks. The grade timer starts after the card
and ticket are ready. It includes the scheduler's second queue check, timestamp
selection, native save, undo eligibility and collection change notifications.
Paired cases also include saving the command receipt and sealed packet. The
benchmark verifies that all 1,000 receipts still point to distinct queued
operations after undo.

| Mode                            | Grade p95 | Grade p99 | Undo p95 |
| ------------------------------- | --------: | --------: | -------: |
| Local only                      |  0.264 ms |  0.398 ms | 0.175 ms |
| Offline with receipts           |  0.463 ms |  0.696 ms | 0.331 ms |
| During attachment staging       |  0.566 ms |  2.392 ms | 0.426 ms |
| Offline with 100 KB description |  1.516 ms |  2.571 ms | 1.167 ms |

All 1,000 media-mode grades began while the separate worker was staging
4,096 files. The largest encrypted packet in the description case was
1,436 bytes. These numbers exclude the renderer, transport between processes,
Time Machine and the network. The timer includes more work than the earlier
native measurements below, so subtracting the two would overstate the cost
of adding receipts.

A follow-up run with temporary receipts enabled for local grades measured
0.307 ms median, 0.828 ms p95 and 1.214 ms p99 for the local save. Undo
measured 0.234 ms p95. The run used the same 1,000 cycles and collection
size, so it includes eviction once the 128-ticket window fills. The local
row above predates that change. These separate runs do not isolate the
cost of writing a receipt.

### Earlier direct native calls

The earlier benchmark ran 1,000 grade and undo cycles
on each copy of a 100,000-card, 500-deck fixture. All 1,000 media-mode cycles
began while the media worker was staging 4,096 attachments.

| Mode                         | Grade p95 | Grade p99 | Undo p95 |
| ---------------------------- | --------: | --------: | -------: |
| Local only                   |  0.164 ms |  0.269 ms | 0.155 ms |
| Offline capture              |  0.277 ms |  0.349 ms | 0.268 ms |
| Capture during media staging |  0.321 ms |  1.013 ms | 0.307 ms |

This timer covers the native answer call on an already queued card.
It excludes scheduler lookup, UI and network time. Do not compare it directly
with the timer-deadline numbers above.

## Reproduce

After the [native build](../apps/sync/README.md#verify), run from the repository root.

```sh
cargo build --manifest-path apps/sync/Cargo.toml --release --locked
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
ORBIT_SYNC_REVIEWS=1 ORBIT_SYNC_HEX=1 ORBIT_SYNC_CHECKPOINT_PAGES=1000 node apps/sync/benchmark-backlog.ts
ORBIT_SYNC_REVIEWS=1 ORBIT_SYNC_CHECKPOINT_PAGES=1000 node apps/sync/benchmark-backlog.ts
ORBIT_SYNC_REVIEWS=1 node apps/sync/benchmark-backlog.ts
ORBIT_SYNC_REVIEW_CACHE=1 node apps/sync/benchmark-backlog.ts
node apps/sync/benchmark.ts
node --test apps/sync/benchmark-note.ts
# Requires the locked Anki wheel in .venv or ORBIT_STOCK_ANKI_PYTHON
for run in 1 2 3; do node apps/sync/benchmark-stock.ts; done
# Requires Google Chrome
pnpm --filter @orbit/web build
ORBIT_SYNC_BROWSER=1 node --test apps/sync/test/review-restart.test.ts
node --test apps/sync/benchmark-review.ts
ORBIT_REVIEW_LARGE=1 ORBIT_REVIEW_LAUNCHES=2 ORBIT_REVIEW_TURNS=560 \
  node --test --test-name-pattern='review .* reduced' apps/sync/benchmark-review.ts
ORBIT_REVIEW_RICH=1 ORBIT_REVIEW_LAUNCHES=2 ORBIT_REVIEW_TURNS=500 \
  node --test --test-name-pattern='review (local|healthy) reduced' apps/sync/benchmark-review.ts
node --test apps/sync/benchmark-navigation.ts
# Optional packet loss run on Docker Desktop for Mac. Only the disposable
# container needs NET_ADMIN to configure its own loopback interface.
docker build -t orbit-sync-netem:local - < apps/sync/test/netem.Dockerfile
ORBIT_NETEM=1 node --test apps/sync/benchmark-navigation.ts
ORBIT_NETEM=1 node --test apps/sync/benchmark-note.ts
ORBIT_NETEM=1 ORBIT_REVIEW_LARGE=1 ORBIT_REVIEW_LAUNCHES=2 ORBIT_REVIEW_TURNS=560 \
  node --test --test-name-pattern='review packet-loss reduced' apps/sync/benchmark-review.ts
```

## Live Cloudflare sync

On December 15, 2026, two independent native profiles on one Mac used the
[Cloudflare deployment](../apps/sync/cloudflare/README.md) at commit `bc96297`,
Worker version `748e9e5d-67ad-4d49-b027-9adb28645586`. A temporary hostname
forwarded requests through a service binding to that deployed Worker. This
selected a separate collection and R2 prefix while leaving the main hostname empty.

- The second profile claimed an invitation and downloaded a three-card seed from R2.
- A deck rename took 205 ms from the local command to receipt by a waiting peer.
  This single observation includes network time and excludes UI rendering.
- A grade survived closing and reopening the offline profile. Two competing grades
  on another card and a discarded server response left both profiles at cursor 4
  with one conflict, zero pending uploads and two matching review rows.
- A 150,000-byte attachment matched byte for byte. The stored encrypted R2 object
  matched its SHA-256 digest. Both revoked credentials returned HTTP 401.
- The temporary forwarding Worker and four R2 objects were removed. The isolated
  Durable Object retains its test history. The main health endpoint returned 204.

The [local Worker tests](../apps/sync/cloudflare/worker.test.ts) additionally exercise
three profiles after a failed pairing download. The test removes the manifest
before retry to force reuse of the verified copy, then checks all three databases
after a lost upload reply. The [media tests](../apps/sync/test/seed-cleanup.test.ts)
verify that removing two names for one recording leaves both histories recoverable.

### Packaged Mac app and iOS Simulator

On December 15, 2026, the packaged Mac app and the full iOS debug app on a
fresh iPhone 18 Pro simulator (iOS 27) used the same deployed Worker version
through a new temporary service binding. The iOS app used Metro for its
JavaScript bundle. Sync traffic went to Cloudflare. Both apps used disposable
profiles. The simulator used the Files picker and a single-use invitation.

1. Publish a three-card encrypted seed. In the Mac library rename Default to
   Astronomy **after** publication. Verify the Mac and the server reach cursor 1.
2. In Orbit on iOS, open Add or import, choose Orbit Sync, select the invitation
   and restart the app. The library showed Astronomy and three available cards.
   This required both the R2 seed and the subsequent change.
3. Keep the phone library open. Rename Astronomy to Solar System on Mac.
   The phone changed to Solar System without a manual refresh.
4. Keep the Mac library open. On the phone, reveal the answer to the first
   card and choose Easy. Both libraries showed two available and one reviewed.
   After closing both apps, read the two databases and the owner service status.
   All three cursors were 3. Each database had an empty outbox and one review
   with the same card ID and ease 4.

The two UIs displayed elapsed study time at different precision (one minute on
Mac and 50 seconds on iOS). This run checked the review and counts. It did
not measure physical-device performance. The test grants were revoked, the
temporary Worker and its three R2 objects were deleted, and the main health
endpoint returned 204. The isolated Durable Object retains the test log.
