# Custom scheduling implementation

## Upstream contract

Pinned Anki 26.09.4 `ts/reviewer/answering.ts` converts scheduling states to JSON including defaults, unpacks current custom data separately for each rating, awaits a user transform receiving `(states, customData, ctx)`, then packs each rating's custom data into its resulting state. `qt/aqt/reviewer.py` runs the transform once for the presented card.

## Node execution

`packages/anki-renderer/src/node/study/custom-scheduling/transform.ts` implements that transform boundary using QuickJS 0.32.0. Each run gets a fresh runtime, JSON input/output, no registered host APIs or module loader, a 16 MiB heap ceiling, a stack limit and a two-second wall-clock deadline plus interrupt and promise-job work limits. Promise jobs run under the same deadline; unresolved promises fail explicitly. This runs JavaScript rules without Node, Python or Qt.

Regression tests cover state mutation, independently inherited custom data, async completion, trailing comments, invalid existing custom data, absent host APIs, isolation across runs, script errors, malformed states, infinite synchronous/asynchronous loops and recovery after failure.

## Desktop browser execution

Desktop review requests a pending browser transform. The shared scheduling program
runs after question HTML is installed in the opaque-origin card iframe. It can
read and modify the real card DOM, and retains a single result per turn. Results
return through the private MessageChannel, tied to the render revision and session
turn. The collection owner rejects stale, replayed and malformed results, then
decodes states through native DescribeNextStates before allowing a grade. The
renderer disables answer/rating controls until acceptance and reports script errors
or a ten-second timeout. Packaged Mac recovery checks cover thrown errors,
never-settling promises and a synchronous infinite loop: grading stays disabled,
the review can be closed, rules corrected in Preferences and the next review
completed without a grade being recorded for the failed attempt. The timeout
does not itself interrupt arbitrary JavaScript; closing the isolated review
disposes its card frame.

Network calls obey the card-frame CSP and browser CORS. Preferences → Collection
→ Card network access approves exact HTTPS domains for the active profile on this
Mac. Empty approvals keep scripts offline. Approvals are stored outside the
collection and cannot be granted by deck imports. Removing an approval blocks
new requests from open frames; previously transmitted requests cannot be recalled.
Connection approvals do not permit downloading scripts or media from those domains.
No Node, collection,
Python or Qt API is exposed to card code. The bounded QuickJS path remains the
default for Node package consumers and syntax validation.

## Review integration

The review queue now caches customized states per issued turn, validates them through native `DescribeNextStates`, displays their intervals and uses them when grading. Script changes invalidate the turn. The Electron bundle includes QuickJS and its transitive WASM dependencies. Native checks cover changed scripts, invalid scripts, stable random results, custom interval/data persistence, duplicate grading rejection, undo/redo and reopening. The packaged test verifies a displayed 12-day interval is saved with the matching custom data. Additional native checks cover learning delays, custom data across successive turns, filtered rescheduling and preview states, replacing a relearning state with review, and rejecting conflicting state variants. The context seed is restored from protobuf JSON to a lossless BigInt, matching Anki’s JavaScript context.

## Remaining work

- Complete the final packaged manifest on the delivered build. Build 336.18.34
  passed a network-dependent scheduling rule using Electron-local HTTPS responses,
  including exact-host denial and live revocation from the same open card. No
  external requests were sent. Policy/CSP and Preferences persistence checks pass.

Imported collection scripts now run through the isolated scheduler. The collection-wide settings editor uses shared dialog/field primitives and the Tiptap source editor with JavaScript highlighting and completions. Saving validates syntax without executing rules; native tests cover conflicts, idempotence, undo/redo, clearing and reopening. Packaged coverage verifies syntax error recovery, saving, reopening, canceling and the subsequent graded interval. Broader compatibility checks remain. DOM access is supplied by the desktop browser execution path above; network support remains constrained by the card-frame policy.

## Runtime reference

QuickJS runtime limits and job execution: https://github.com/justjake/quickjs-emscripten/blob/main/doc/quickjs-emscripten-core/classes/QuickJSRuntime.md

## Published FSRS4Anki compatibility

The unmodified FSRS4Anki 6.1.1 custom scheduler at upstream commit
`ff7c85cee735472d1c9cec0b9252d184087f74d8` runs with Orbit's deck name and BigInt
seed context. A checksum-pinned, MIT-licensed fixture verifies new-card interval
changes, deterministic replay and separate per-rating stability/difficulty data.
The source was compared byte-for-byte with the immutable upstream URL. This is
coverage of that configuration and state, not every third-party scheduler.

Its optional `display_memory_state` setting uses `document`. A real Chromium test
now verifies the shared program renders that diagnostic and replaces its prior
status element, with the same output states as the default configuration. The
Node-only QuickJS runner still reports the missing DOM explicitly. An additional cross-engine regression compares QuickJS with V8 for review,
learning, relearning and filtered-review states; empty and inherited custom data;
global and nested-deck configurations; an edited retention override; and the
maximum unsigned 64-bit seed. All 48 combinations match, including output
intervals and serialized custom data. Native grading/persistence remains covered
by the separate custom-study tests, rather than this engine comparison.
