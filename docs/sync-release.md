# Orbit Sync release readiness

The [functionality tracker](sync-progress.md) measures implemented behavior. These
checks still apply before rollout. A successful sync on two profiles does not
establish physical device latency, production recovery or beta reliability.

## Hardware and performance

- [ ] Pair a physical iPhone, interrupt setup, grade offline, reconnect to Mac and verify the result on iPad.
- [ ] **Partial** Complete the [release workload matrix](sync-engine.md#budgets-to-test) on reference Mac, iPhone and iPad with at least 1,000 interactions per condition. [Repeated keyboard runs](sync-measurements.md#repeated-keyboard-grading-across-launches) cover 1,000 grades per condition on one Mac with sync disabled, a healthy 50 ms relay, [offline study through restart](../apps/sync/test/review-restart.test.ts), a stalled endpoint, a 2 s round trip with a lost upload response and repeated disconnects. [Active replay](sync-measurements.md#keyboard-grades-during-active-replay) covers more than 1,000 grades each during catch-up with note edits and with grades in a separate deck tree. [Large collection runs](sync-measurements.md#reviewing-a-large-collection-during-replay) cover 1,120 local grades, 1,120 grades with random packet loss and over 1,000 each during active note and grade replay with a million historical reviews. [Offline storage samples](sync-measurements.md#storage-during-offline-study) separate queued body bytes from database growth at restart.
- [ ] **Partial** Meet the input feedback budget of one frame at p95 and 50 ms at p99, including during catch-up. [Mac results](sync-measurements.md#keyboard-grading-in-chrome).
- [ ] **Partial** Save a grade or ordinary note durably within 30 ms at p95 and 75 ms at p99. [Grade measurements](sync-measurements.md#cost-of-a-grade), [10,080 input-to-receipt samples](sync-measurements.md#from-grade-input-to-local-receipt) and [1,000 ordinary note saves per network condition](sync-measurements.md#ordinary-note-saves) cover the Mac. The [Swift collection benchmark](sync-measurements.md#mobile-collection-receipts-on-mac) verifies paired and local grades and edits after reopening. Physical mobile timings remain open.
- [ ] **Partial** Show a usable prewarmed text card within 80 ms at p95 and report motion separately. [Chrome results](sync-measurements.md#keyboard-grading-in-chrome). [Mobile collection results](sync-measurements.md#mobile-collection-receipts-on-mac) stop at the next question's HTML. Physical display timings remain open.
- [ ] **Partial** Populate the warm library and browser within 100 ms at p95 and measure cold launch, search and Statistics separately. [Mac navigation measurements](sync-measurements.md#warm-library-and-card-browser) cover 1,000 visits per destination in seven conditions, including a lost upload response, random packet loss and repeated reconnects. Warm p95 peaked at 33.1 ms for the library and 57.3 ms for the browser. Physical iPhone and iPad measurements remain open.
- [ ] **Partial** Limit sync overhead to 5 ms at p95 with no sync UI task over 50 ms. [Mac comparison](sync-measurements.md). Chrome reported no long tasks across [nine review conditions](sync-measurements.md#from-grade-input-to-local-receipt). [Formatted answers with a local image](sync-measurements.md#formatted-answers-with-a-local-image) showed a maximum p95 increase of 2.4 ms across 1,000 local and 1,000 paired grades.
- [ ] **Partial** Show peer edits within 500 ms at p95 and 2 s at p99 over a 50 ms round trip. [Mac measurements](sync-measurements.md#visible-peer-updates) cover 1,000 grades and 1,000 renames. Physical devices remain open.
- [ ] **Partial** Receive the first page within 1 s and drain 10,000 changes within 15 s while grading stays in budget at 50 ms RTT and 20 Mbps. [Reconnect measurements](sync-measurements.md#catch-up-during-study). [1,229 keyboard grades](sync-measurements.md#grading-during-a-bandwidth-limited-reconnect) met the Mac browser targets during full-speed replay. Physical iPhone and iPad checks remain open.

## Operations and rollout

- [ ] Complete independent security and recovery review, including key handling, deletion and retention. [Reproduce the recovery checks](../apps/sync/README.md#reproduce-the-recovery-checks) before reviewing the deployment.
- [ ] **Partial** Validate packaged apps and internal profiles, then run the proposed 30-day invited beta without unexplained divergence or lost commits. The [ad-hoc Mac bundle](../apps/sync/README.md#verify-sync-in-the-packaged-mac-app) passed local-only setup, stalled review through restart, peer replay, live reviewer updates and session-only sign-in with disposable profiles. Distribution Keychain persistence, physical devices, internal profiles and the beta remain open.
- [ ] Default new links to Orbit after all release gates pass, then complete the hosted AnkiWeb sunset while preserving local-only use and file interchange.

The release relay passed all 38 [recovery tests](../apps/sync/README.md#reproduce-the-recovery-checks)
on December 15, 2026. These cover the native server. The Cloudflare deployment
needs its own recovery drill for SQLite and R2, including revocations that
postdate a restore point. The [hosting guide](../apps/sync/cloudflare/README.md#operational-boundaries)
lists the differences.

Before enabling automatic pruning of private history or R2 objects, establish
which copies can still be recovered from offline devices, old backups and
unfinished transfers. The current policy retains those objects. Old digest-only
inventories cannot reconstruct missing object IDs. Review physical-device cleanup
UI and arbitrary script-generated media paths separately. Orbit blocks cleanup
when scripts make references uncertain.
