# Card browser parity

## Current verification

The complete 49-command packaged manifest passed on **336.22.56**, including
browser source management, branch/row dragging, virtualized infinite scrolling,
cross-viewport selection, Cards/Notes conversion, preview synchronization,
inline editing, native shortcuts and toolbar alignment. Evidence:
`/tmp/orbit-mac-3362256.log`. The current build's expanded run is tracked in
[the release checklist](v1-release-checklist.md).

The opening matrix below is the **historical baseline inventory**. Its gap column
records the initial findings; the dated implementation/verification sections
below resolve those findings. It is not the current open-release-gate list.

## Historical baseline inventory

This inventory uses the stock browser in Anki Desktop 26.9.4 as its baseline. A workflow counts here when it can be performed in Orbit’s Electron workspace. The baseline includes both Cards and Notes modes. [Browsing](https://docs.ankiweb.net/browsing.html) · [Searching](https://docs.ankiweb.net/searching.html)

| Workflow                          | Available in Orbit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Remaining gaps or verification                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Search and saved searches         | Both modes use Anki’s search parser. Orbit adds grouped filters, deck and tag suggestions, and saved searches that can be run, edited and deleted. The sidebar tree searches decks, tags, note types, fields, templates, daily activity, card states, flags and saved searches. Selection modifiers join, negate or replace terms with Anki’s parser. Recent searches keeps the latest 30 submitted expressions per profile, shared between Cards and Notes. Open it from the search field with the history button or Down Arrow.                                                                                                                                                                                                                                                                                                                                                             | Individual operators and localized inputs have partial test coverage.                                                |
| Browse columns                    | Cards offers all 19 stock columns plus Orbit’s State column. All 17 sortable stock headers sort the full result. The question can be pinned. Notes offers all 19 stock columns. Its 14 sortable headers order the whole result. Faces, original position and FSRS values use the first sibling. Deck, earliest eligible due date, average ease, average interval, and history summarize siblings. Both modes honor template fonts and sizes on Question, Answer and Sort field, and the sort field’s right-to-left setting. The template editor can set or clear the browser question, answer, font and size for each card type. Both modes remember column visibility, widths, order and sorting. Drag headers or use their context menus to reorder. Drag a divider or focus it and use arrow keys to resize.                                                                               | Translated column labels still need parity checks.                                                                   |
| Select across results             | Select all matches and invert operate across pages. Select Notes expands checked rows to all rows belonging to those notes, including siblings outside the original search. Shift-clicking a checkbox checks or clears an inclusive range across pages in the current sort order. Shift+Space works from the focused card cell or note title. Drag vertically from a row or its checkbox to select or clear consecutive rows in either mode. Shortening the drag restores the original selection outside the range; Shift-click can extend from its start. Holding near either edge scrolls the current page while extending the range. Escape restores the pre-drag selection. Pointer cancellation or window blur cancels the gesture; release and grid replacement dispose its animation and listeners. Start sideways to copy a range of cells or drag a checked title to a sidebar deck. | Dragging across pages and focus/selection retention across every sort and mode switch need separate coverage.        |
| Act on notes and sibling cards    | Notes mode resolves all sibling cards for move, scheduling, suspend, bury and flags. Right-click or Shift+F10 opens these actions on the checked selection. A single card or note also offers Card Info. Note actions include edit, copy, mark, tags, find and replace, change type, delete and export.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Verify remaining native shortcuts and the full undo/redo sequence across commands.                                   |
| Inspect and preview               | Card Info and a separate card preview window are available. From the note inspector, row menu or Workspace menu, Card Info opens the first sibling. Previous and Next step through the note’s cards. Returning restores the Notes search and checked rows. In Notes mode, preview opens the first card of each checked note.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Sort membership is tested natively; packaged tests cover bidirectional focus/page synchronization and checked order. |
| Organize and study search results | Manage tags renames, removes and moves whole branches across the collection, including implicit parents. Drag branches onto a parent or use Move to with a keyboard or touch. It clears unused registry entries and offers Undo. Orbit also has deck organization, selection-scoped tag editing, field-based duplicate search scoped to any Anki expression, and a filtered deck builder with two search terms. The browser’s Find duplicates dialog starts with the draft query and active view, opens matching groups in Notes and can tag the report with undo. In either browser mode, Study this search seeds either term with the search box text and active view.                                                                                                                                                                                                                      | Direct cross-item drag and drop; tree menus now open existing deck and tag management flows.                         |
| Editor and navigation             | Edit opens the shared note editor. The grid supports keyboard cell navigation and range copy. Native Go commands, inspector arrows and shortcuts move to the first, previous, next or last match across pages in both modes. The Go menu also focuses the search field, result list, current note editor, browser tree and sidebar filter. Workspace menu commands operate on the selection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Anki’s inline editor layouts and remaining browser shortcuts. Add-on browser extensions are excluded from V1.        |

## Regression coverage

- [Packaged browser sidebar](../apps/desktop/test/browser-sidebar.ts) verifies exact matching notes for parent decks, quoted searches, literal wildcard tags and all four modifiers, reverse-card ordinal selection, saved searches, rail expansion and compact sidebar focus.

- [Packaged result navigation](../apps/desktop/test/browser-go.ts) checks paging across 123 matches, keyboard shortcuts, checked rows, draft search text, filtered Notes and menu availability with an editor open. The [focus checks](../apps/desktop/test/browser-focus.ts) cover search text selection, returning to the current row, editing a source or rich field, compact drawer dismissal and empty results.

- [Browser appearance](../packages/collection/test/browser-appearance.test.ts) compares row typography and direction to Anki for standard, reverse and cloze cards and Notes mode. The [packaged grid test](../apps/desktop/test/browser-appearance.ts) checks the rendered columns, RTL alignment, default typography and compact layout.

- The [tag catalog tests](../packages/collection/test/tag-catalog.test.ts) cover implicit parents, literal wildcard names, stale catalogs, repeat submissions, unused tags and Undo. The [packaged tag manager test](../apps/desktop/test/browser-tag-catalog.ts) changes branches outside the current search, drags a tag branch, moves multiple tags to the top level by keyboard, checks removal and cleanup, and opens the native menu in Notes mode at compact width.

- The [browser duplicate finder test](../apps/desktop/test/browser-duplicates.ts) checks the toolbar and native menu, scoped results, cancellation, compact layout, opening a group in Notes, and the exact tagged and restored note IDs.

- The [profile history tests](../packages/collection/test/browser-search-history.test.ts) cover Anki history migration, normalization, ordering, capacity, reopen and profile isolation. The [browser history test](../apps/desktop/test/browser-search-history.ts) submits, recalls and reruns expressions in both modes using the keyboard and menu.

- The [Notes Card Info test](../apps/desktop/test/note-card-info.ts) checks both sibling IDs under a reverse-card-only search, the previewed face, search and selection retention, and the native menu.

- The [browser study search test](../apps/desktop/test/browser-study-search.ts) covers both term positions, active views, an unsubmitted OR query, retained selection on cancel, preview eligibility, and deck creation.

- The [card grid comparison](../packages/collection/test/card-grid-page.test.ts) checks the ten added columns against Anki’s stock browser, sorts 52 cards across two pages in both directions for each new sortable header, and exercises a concurrent note edit.
- The [Electron column layout test](../apps/desktop/test/column-layout.ts) covers pointer and keyboard resizing, header dragging, column menus, pinned behavior at 390 px, independent layouts after reload, and resetting widths.
- The [Notes comparison](../packages/collection/test/note-grid-page.test.ts) checks all 19 columns against Anki, including browser template overrides, media and TTS, split and filtered decks, missing memory state, and mixed sibling scheduling. It checks all 14 sort keys across two pages in both directions. The [Notes browser test](../apps/desktop/test/note-grid-audit.ts) checks column visibility, display-only headers, sorting, independent view preferences and bulk tag actions from the context menu.
- [Packaged sibling selection](../apps/desktop/test/browser-siblings.ts) starts with one matching reverse card. Its sibling lives in a filtered deck. The test expands the search, checks the first-card preview, sets and undoes a due date, then inspects SQLite to confirm exactly which cards were suspended and moved.
- The [row context menu test](../apps/desktop/test/row-context-menu.ts) checks bulk actions across pages, keyboard targeting of an unchecked row, and focus restoration on dismissal.
- The [Electron row range test](../apps/desktop/test/browser-row-range.ts) compares the exact checked IDs across three filtered pages in both modes, including keyboard extension, reverse deselection, clearing the anchor, and extending after a sort reversal. It flags the resulting cards and tags the resulting notes through the row menu, then compares the actual search results to the expected IDs.
- [Grid selection](../apps/desktop/test/grid-audit.ts) inverts a four-row selection in a 52-card result and checks a row on the second page. [All matching rows](../apps/desktop/test/all-matches-audit.ts) exercises bulk operations across page boundaries.
- [Saved searches](../apps/desktop/test/saved-search-audit.ts), [find and replace](../apps/desktop/test/replace-audit.ts), [scheduling](../apps/desktop/test/schedule-audit.ts) and [preview navigation](../apps/desktop/test/preview-navigation.ts) cover their respective workflows. The [Node selection tests](../packages/collection/test/browser-batch.test.ts) compare sibling membership and order against an Anki-created collection.

- [Packaged row drag](../apps/desktop/test/browser-row-drag.ts) verifies row and checkbox drags, flag shortcuts, reverse/contract, deselect, preservation of outside rows, keyboard extension from the drag anchor, context-menu targeting and independent cell-range selection in the rebuilt Electron app. A 64-note fixture verifies downward selection, upward deselection, Escape restoration and stopped scrolling after release/cancel in both modes.

## Native toggle commands

The Workspace menu and Ctrl/Cmd+J toggle suspension; Ctrl/Cmd+Shift+J toggles burial; Ctrl/Cmd+1–7 toggle flags. Ctrl/Cmd+K invokes the existing note-mark action in the browser; workspace search remains available from the sidebar. Commands are unavailable behind editor dialogs.

Card toggles use the current checked row to choose the operation for the full checked selection. If the inspected row is outside the checked selection, the first checked row supplies the state. If nothing is checked, the inspected row is the target. Notes mode resolves every sibling and uses the first card by template ordinal for the current note. Repeating the current flag clears it. Restoring a mixed buried/suspended selection restores both states, matching pinned Anki behavior. Decisions read current state in the native collection owner, rather than trusting cached UI state. Selection survives these toggles.

- [Native toggle tests](../packages/collection/test/browser-toggles.test.ts): all seven flags, current-card mixed flags, mixed burial/suspension, sibling expansion, untouched outside cards, stale/invalid targets, and undo/redo.
- [HTTP validation](../apps/api/test/browser-toggles.test.ts): malformed modes, selections, current IDs, actions and flags rejected before dispatch.
- [Packaged toggles](../apps/desktop/test/browser-toggles.ts): native menu dispatch, accelerator registration, actual renderer keyboard input for J/Shift+J/7/K, repeated toggles, checked-row retention, sibling effects, editor dialog isolation, and mark/search conflict prevention.

## Mixed note-mark selections

The bulk mark button and Ctrl/Cmd+K now follow the current selected note, matching the pinned Anki browser. A marked current note unmarks the selection; an unmarked current note marks it. If the inspected row is outside the selection, the first checked row supplies the state. The native owner validates all targets and reads current tags at execution time. Sibling cards are deduplicated by note; unrelated tags and outside notes remain unchanged. Selection stays checked. Explicit context-menu Mark/Unmark actions retain their stated direction.

Native tests cover mixed selections in both directions, case-insensitive marks, sibling deduplication, stale-target rejection and undo/redo. The full Electron smoke test exercises native menu dispatch on mixed cards, retained checkboxes, repeated marking, marked search results, inspector actions and Notes mode.

## Interleaved browser history

[Collection sequence test](../packages/collection/test/browser-history-sequence.test.ts) compares complete relevant card and note snapshots after each operation, each undo and each redo across marks, flags, tags and suspension. It also checks stale menu tickets, stale inline tag undo, repeated commands, and redo invalidation after a new edit. Sibling and outside-note state are included in every snapshot.

[Packaged menu sequence](../apps/desktop/test/browser-history-sequence.ts), run by the existing browser toggle test, dispatches flags, suspension and marks through the native Workspace menu, then undoes, redoes and restores them through the native Edit menu. Every transition is checked against the actual SQLite state of the disposable profile. This verifies that sequence, not every possible combination of browser commands.

## Notes preview order

Selected-note preview now sends the current Notes query, scope and sort to the
collection owner, with checked note IDs. The owner orders matching notes using
Anki's Notes search, intersects the selection, and previews each note's first
sibling by template ordinal. This replaces the previous card-ID search, which
lost Notes ordering. Native tests cover every supported Notes sort in both
directions, out-of-order checked selections and stale IDs. An API session test
verifies mode/sort forwarding and the first sorted preview.

[Packaged Notes preview](../apps/desktop/test/note-preview-order.ts) passed on
build **335.14.49**: descending sort, notes checked in reverse result order,
first-sibling rendering for a reversed note, and forward/back navigation. The
same run verifies checked Cards preview still follows result order. The test is
included in `pnpm test:mac`. The packaged workspace review regression also passed
on this build, including persisted grading and absence of Python/Qt processes.
The preceding full packaged suite passed on 335.14.41; only these focused packaged
checks have been rerun for the Notes ordering change.

The Notes inspector also passes its query, scope, mode and sort when opening
preview. It starts at the inspected note's first sibling and enables navigation
through the complete sorted Notes result, rather than opening a one-card session.
Build **335.14.52** passed the expanded packaged preview test: opening Quartz at
2 of 4, moving to Moss at 3 of 4, returning to Quartz, then checking selected Notes
and selected Cards navigation. This verifies inspector-initiated navigation;
live synchronization when the browser focus changes remains a separate gap.

## Live browser preview following

Build **335.14.55** adds live following through the named `usePreviewFollow` hook.
Changing the inspected row or its search/sort updates an existing browser-owned
preview. Notes resolve their first sibling. The API ignores follow requests when
no browser preview session exists, and the Electron host neither creates a window
nor takes focus for these updates. Standalone previews (for example Card Info)
remain independent. Session revision checks discard work completed after closure.

The packaged Notes preview test verifies that changing the inspected note updates
the existing window to the corresponding position, leaves focus in the browser,
and does not reopen the preview after it is closed. API tests cover standalone
preview isolation and closing while card validation is pending. Cards and Notes
selection preview regressions also pass on this build. These checks supersede the
inspector-following gap noted above; two-way synchronization from preview navigation
back to the browser selection is not implemented by this change.

## Preview source audit and replay shortcut

The pinned `qt/aqt/browser/previewer.py` defines R for audio replay, a saved
back-side-only toggle with B, and a Ctrl/Cmd+Shift+P close shortcut. Its previous/
next actions first switch card sides, then call the parent browser's previous/next
card actions. Orbit currently separates Show front/back from Previous/Next card.
The saved back-side-only toggle, close shortcut, and preview-driven browser
selection remain open parity items; browser-to-preview following alone does not
prove those workflows complete.

R now replays audio both from the preview chrome and from the card frame, including
single-card previews. The Replay button exposes the shortcut. Editing imported
card inputs does not trigger replay. Build **335.14.57** passed the expanded
packaged preview test using trusted keyboard events in both focus locations and
an editable card input. The test observes the playback-handler boundary; separate
playback-state tests cover file/speech sequences, replacement, failures and empty
sequences. Existing Notes ordering, window following and selected Cards preview
checks passed in the same packaged run.

## Native preview close shortcut

Build **335.14.59** handles Cmd+Shift+P on macOS (Ctrl+Shift+P elsewhere) in the
preview window's Electron keyboard handler. It closes only that preview and clears
the session through the normal window-close path. The handler ignores repeats,
composition, and additional Alt/opposite-command modifiers.

The packaged regression passed with focus in the card frame and in the preview
chrome, using Electron `webContents.sendInputEvent`. Playwright's browser-protocol
keypress did not exercise the native close handler in this run, so this is native
input-path evidence, not a claim of a physical-keyboard test. The existing check
also confirms that a later browser row change does not reopen the closed preview.
This completes the close-shortcut implementation noted in the source audit above.

## Saved back-side-only preview

Build **335.15.2** adds a stock Checkbox/Field control to the preview footer. It
reads and writes Anki's `previewBothSides` collection key (default false). Enabled
previews render the answer template directly, including any FrontSide content in
that template, and remain on the answer when navigating. Disabling returns to the
front. The control prevents concurrent saves and reports failures.

The native preference test verifies the key and collection reopen. The packaged
preview test verifies answer display, navigation while enabled, reopening another
preview with the saved option, and returning to the front when disabled. Existing
replay, close, following, and Cards/Notes ordering checks pass in the same run.
A captured 760-by-560 preview was inspected for checkbox/footer alignment. The B
shortcut and Anki's special audio suppression for this mode remain follow-up items;
this section does not claim the full preview audit is complete.

## Back-side-only keyboard control

Build **335.15.5** adds B to toggle the saved back-side-only option from preview
chrome and card content. The frame message is enabled only when its host supplies
the preview action. Editable card controls, modified keypresses, composition and
repeats are excluded. The stock checkbox exposes `aria-keyshortcuts` and a tooltip.
The packaged test toggles on from the card frame, navigates and reopens with the
saved setting, then toggles off from the chrome. Typing B in an imported input is
also checked. Existing replay, closure, following and selection checks pass.

Audio follow-up detail from the pinned previewer: back-side-only autoplay plays
all question tags followed by answer tags that are absent from the question.
It does not simply suppress question audio. Preserve original per-side audio
indices for inline replay buttons when implementing this separate autoplay order.

The separate autoplay order is now implemented without changing either side's audio
array. Policy tests cover repeated front tags, cross-side duplicates, and distinct TTS
settings. `test/preview-autoplay.ts` runs inside the renderer browser integration test:
the actual React frame sends the order over MessageChannel, the bridge resolves file
and TTS entries for browser playback or forwards original indices to the native host,
and inline/manual replay remain independent of that autoplay override. Disabled
autoplay, absent overrides, and empty overrides are checked. Browser speech is observed
at its playback boundary; audible macOS speech is not asserted by this test.

## Side-aware preview arrow navigation

Build **335.15.24** implements the pinned previewer's arrow policy in both host
chrome and sandboxed card content. Right reveals a question before advancing;
Left returns an answer to its question before moving backward. Back-side-only
mode skips side changes. Single-card previews also receive arrow actions, with
out-of-range moves ignored. Pending card loads and navigation block stale actions.
Explicit Previous card/Next card buttons retain direct-card behavior and no longer
advertise the side-aware arrow shortcuts.

The packaged Notes preview test verifies frame Right/Left without changing the
cursor, then chrome Right to reveal, Right to advance, and Left to return to the
previous card. Existing sort, checked selection, persisted back-only, follow,
replay and closure checks pass. `pnpm check` passes. Preview-to-browser row
synchronization remains a separate parity item.

Enter now follows the same forward-step policy from preview chrome and card content.
Focused buttons/links retain their own activation, and imported editable controls do
not trigger navigation. Packaged coverage checks Enter reveal/advance, the last-card
boundary, host Enter reveal, and an imported input exclusion. The existing preview
ordering/follow/close regression and repository checks pass after rebuilding.

Before the synchronization work below, the return path was missing: `previewAt` returned
only a card ID, and `usePreviewFollow` only sent browser changes outward. The fix needed
a session-scoped event carrying the matching browser row and
page (including Notes mode), plus suppression of the echoed browser-follow request
so a preview step does not reload its window or replace a checked-card sequence.

## Preview navigation reflects into the browser

Build **335.15.29**: the API preview session now publishes scoped location changes through Electron's
existing workspace event bridge. The browser resolves the location against its
current sorted match IDs, maps card IDs to note IDs in Notes mode, and selects the
correct row/page without changing checked rows or focusing the window. Mismatched
search scopes and stale asynchronous query results are ignored.

A reflected follow request for the same card/search is a no-op in the preview
session. This preserves its token, checked sequence, current face and window instead
of reopening it. Session tests cover notification scope, checked-sequence retention,
and invalidation after close. Packaged tests cover inspected Notes rows, no focus
steal, checked order, and both directions across the 50-row boundary in Cards and
Notes. The page-boundary test also asserts an unchanged preview URL and cursor.
`preview-browser-pages.ts` is included in the full Mac verification command.

## Source-tree management entry points

Source deck and tag rows now use shared ContextMenu primitives. Manage tag opens
its existing stock Dialog with the clicked tag already selected; Organize deck
opens the existing drawer for that exact deck. Both reuse collection-wide operations
and undo. Closing returns focus to the originating row, or the sidebar filter when
a rename removed that row. The tree's existing click/modifier search behavior is
unchanged. Non-editable source categories do not expose a management menu.

The packaged sidebar regression covers right-click tag rename/undo, Shift+F10 deck
rename/undo, catalog refresh, and the existing search/modifier/rail/compact flows.
Electron needs an explicit Shift+F10-to-contextmenu adapter; this is shared with card
rows rather than reimplemented in either component. Captures at
`/tmp/orbit-source-menu.png` and `/tmp/orbit-source-deck.png` were inspected for menu
placement, stock field treatment, drawer hierarchy and bottom-aligned actions.
Direct cross-item dragging in the source tree remains separate unfinished work.

## Preserve the inspected row when sorting

Sorting now resolves the inspected row's position in the complete new result
order before loading its page. Previously it always loaded page zero, so an
inspected row that moved across the 50-row boundary disappeared from the inspector.
Checked IDs remain unchanged. A later search or navigation cancels an obsolete
position lookup; lookup failures use the browser's existing error surface.

`browser-sort-position.ts`, invoked by `preview-browser-pages.ts`, verifies both
Cards and Notes with 55 notes: check and inspect Specimen 00, reverse the order,
verify the five-row final page and preserved checkbox/inspector, then restore the
ascending order and verify the 50-row first page with the same state. The packaged
run passed on **335.15.57**, alongside preview page synchronization. `pnpm check`
also passed (`/tmp/orbit-sort-check.log`).

This closes the demonstrated cross-page sort-position defect. Mode switching
still clears checked IDs and only restores the related note when it is on the
loaded page; preserving selection across modes remains a V1 gap.

## Preserve selection across Cards and Notes

Mode switches now convert checked and inspected identities through the Node
browser-selection command, intersect them with the destination's matching IDs,
and locate the inspected item using that mode's saved sort order. A checked card
becomes its note; a checked note expands to matching sibling cards. Cards excluded
by the current query stay excluded. The transition keeps the old mode intact on
lookup failure and uses the existing busy/error handling. The previous first-page
`preferredNote` fallback has been removed.

`browser-mode-selection.ts` is included in `test:mac`. Its disposable fixture has
56 notes/57 cards. It checks opposite saved sort directions and page boundaries,
checked identities, inspected rows, and reverse-card sibling expansion. The first
packaged run passed on **335.16.0**, followed by the sort-position and bidirectional
preview regression. `pnpm check` passed. A further scoped-query case verifies
that `card:1` retains only its matching sibling after a Notes round-trip.

This supersedes the preceding mode-switch gap for the tested transitions; it does
not claim every concurrent operation, translated label, or shortcut is covered.

## Drag branches in browser sources

Build **335.16.4** supports direct deck/tag branch dragging in the browser sidebar.
A branch can be dropped under another branch of the same kind or on its category
heading to return to the top level. Stock SidebarMenuButton active styling marks
the target. Source identity stays in memory; external drag payloads are not parsed.
Self/descendant and mixed-kind drops are rejected. Existing Node organization
commands validate and apply changes; a stock Alert offers Undo. Context-menu
organization remains available for keyboard operation.

`sidebar-drag.ts`, included by `browser-sidebar.ts`, passed packaged checks for
deck-to-deck and tag-to-tag moves, both top-level moves, hierarchy updates and Undo.
The rest of the existing sidebar suite also passed. `pnpm check` passed at
`/tmp/orbit-source-drag-check.log`. Multi-branch dragging in the sidebar and moving
card rows onto source branches remain separate work; this closes single-branch
organization, not every drag/drop interaction in Anki.

## Undo deck moves

Build **335.16.21** adds an inline Undo receipt to the existing Move deck action.
The Node operation records the native undo identity after SetDeck and rejects a
receipt when a newer collection edit has replaced that step. Repeated use of a
successfully consumed receipt is harmless. This reuses the native undo stack,
preserving scheduling data and previous edits instead of reversing the move with
a second SetDeck operation.

`browser-move-undo.test.ts` verifies exact-card moves, untouched siblings, complete
restoration, repeated/stale receipts and rejection of partial or invalid targets.
It passed alongside the existing browser edit/history tests. The packaged
`browser-siblings.ts --packaged` check passed: moving both cards of a note to
Archive, clicking Undo, and verifying the previous suspension remains intact.
`pnpm check` passed at `/tmp/orbit-move-undo-check.log`. Direct row-to-sidebar deck
drops remain open; this closes the missing undo behavior needed by that workflow.

## Move browser rows onto sidebar decks

Build **335.16.25** supports dragging checked card titles onto a sidebar deck.
The entire checked selection moves, including checked IDs outside the current
page. In Notes view, dragging an unchecked note selects that note and moves its
sibling cards; dragging a checked note uses the checked note selection. The
selection remains checked after a drop, with the result and guarded Undo action
in the existing batch toolbar. Keyboard users retain the Move deck dialog.

Unchecked Cards-view cells retain their copyable range-drag gesture. An initial
implementation intercepted that gesture; the existing range regression detected
it, and title dragging is now enabled only for checked card rows. The sidebar
uses its stock active-row styling for valid targets. Drag identity stays inside
the browser instance, and external MIME payloads cannot supply collection IDs.

`card-deck-drag.ts` passed packaged checks for multi-card moves, an unchecked
note's sibling expansion, selection retention, exact Undo restoration and an
external payload rejection. It is included in `test:mac`. The existing
`browser-row-drag.ts` and `browser-sidebar.ts` suites also passed, including cell
range selection, checkbox auto-scroll/cancellation, branch moves/Undo and source
search/focus interactions. `pnpm check` passed at
`/tmp/orbit-card-deck-drag-check.log`. Multi-branch sidebar dragging remains open.

## Virtualized infinite scrolling

Cards and Notes now use TanStack Virtual over the existing UI-library tables.
The browser fetches contiguous 50-row chunks near the scroll boundary and mounts
only the viewport plus eight overscan rows. The footer reports total results and
loading status instead of page buttons. First/last result navigation can jump
directly to a distant chunk, then scrolling loads adjacent chunks in either
direction. Loaded data remains cached for the current search; virtualization
bounds DOM size, not the total cached data size.

Checkbox selection uses stable card/note IDs across recycled rows. The header
checkbox selects loaded rows; the existing select-all-matches action still
selects the full query. Keyboard cell focus waits for recycled rows to mount.
Row-range dragging, deck drops, preview navigation, sorting, and mode changes
retain their existing identity-based behavior. Loading failures expose Retry
for the failed direction without automatically retrying in a render loop.

Packaged build 335.16.48 passed `browser-infinite.ts` with 400-card fixtures in
both modes: 300 loaded rows, fewer than 65 mounted rows, retained selection,
first/last jumps, backward loading, and keyboard traversal across 65 rows.
`browser-mode-selection.ts`, `preview-browser-pages.ts`, `browser-row-drag.ts`,
and `card-deck-drag.ts` also passed. `pnpm check` passed. Older standalone oracle
audit scripts that explicitly operate page buttons require migration to scroll
navigation; they are not evidence for the new scrolling behavior.

Build **335.16.53** additionally queues Arrow Down at a loading boundary until
the next row arrives, and gives sticky headers an opaque background so scrolled
text cannot bleed through them. The 400-row infinite-scroll regression passed
again on that build, with screenshots inspected from `/tmp/orbit-infinite-screens`.
Final formatting, lint, and all eight workspace type checks passed at
`/tmp/orbit-infinite-final-check.log`.

## Range audit after virtualization

Build **335.17.22** passed the migrated `browser-row-range.ts --packaged` audit
(`/tmp/orbit-range-scroll.log`, exit 0). The audit now seeds through the Node
native binding and traverses stable IDs across virtual windows, replacing the
obsolete `browser-range-pages.ts` helper. It verifies the exact 120-card/105-note
fixture, forward inclusive ranges, reverse deselection, Shift+Space without an
anchor, anchor preservation after re-sorting, and exact bulk flag/tag targets in
Cards and compact Notes. Inspector navigation is explicitly closed in compact
mode before traversing the underlying table. The audit is now included in the
full Mac release manifest as well as the development Electron suite.

## Multiple sidebar branch moves

Build **336.15.28** adds an explicit Select branches mode using the UI-library
Toggle and the existing tree rows. It supports selecting multiple decks or
multiple tags without changing the normal click/modifier search behavior. Drag
one selected row to move the whole selection. A new deck operation snapshots the
hierarchy, reduces parent/child selections to independent roots, rejects cycles
and destination collisions, and invokes native ReparentDecks once. Undo restores
all branches together. Tag moves use the existing atomic tag catalog operation.

`native-move-branches.test.ts` passes exact descendant paths, parent/child
selection normalization, top-level moves, stale hierarchy rejection, collision
rejection, repeat submission, Undo and Redo. `browser-sidebar.ts` on this build
passes two-deck and two-tag dragging with Undo, plus all existing single-branch,
search modifier, context management, native focus and compact-sidebar checks
(`/tmp/orbit-branches-ui.log`, exit 0). This closes the previously open
multi-branch source-drag item; broader browser parity is not inferred from it.

## Browser action shortcut checkpoint

Build **336.15.33** adds shared Electron/renderer bindings for select all matches
(Cmd/Ctrl+Alt+A), invert (Cmd/Ctrl+Alt+S), copy note (Cmd/Ctrl+Alt+E), change note
type (Cmd/Ctrl+Shift+M), tags (Cmd/Ctrl+Shift+A), scheduling (Cmd/Ctrl+Shift+D),
find/replace (Cmd/Ctrl+Alt+F), and delete (Cmd/Ctrl+Delete). These derive from the
pinned browser.ui actions; scheduling opens Orbit's combined scheduling panel.
Mac Option letters use physical key codes. Existing Orbit navigation bindings
remain unchanged.

Verification exposed and fixed Select All's availability: it was previously
mounted only with the bulk toolbar's all-matches prompt. Select All and Invert now
have persistent command targets, enabled for nonempty results and disabled while
editing or handling another operation. `browser-action-shortcuts.ts` passed
native accelerator values, real renderer keyboard actions, all/invert without an
existing selection, panel opening, and editor isolation. It is part of test:mac.
Evidence: `/tmp/orbit-action-shortcuts.log` (exit 0); formatting/lint/types passed
at `/tmp/orbit-action-check-final.log`. Other shortcut aliases and inline editor
layout remain separate audit items.

## Direct action modes and additional keyboard bindings

The pinned browser.ui audit identified missing direct-mode entry points. Orbit
now uses shared native/renderer bindings for Reposition (Cmd/Ctrl+Shift+S), Reset
to new (Cmd/Ctrl+Alt+N), Grade now (Cmd/Ctrl+Shift+G), Remove tags
(Cmd/Ctrl+Alt+Shift+A), and Change deck (Cmd/Ctrl+D). These open the corresponding
panel and select its action; they never apply a destructive change directly.
The batch reducer carries the requested initial action. A subsequent ordinary
panel open resets it, so Remove tags does not become the default Add-tags mode.

Export selection uses Cmd/Ctrl+Alt+Shift+E. The pinned Anki binding is
Cmd/Ctrl+Shift+E, but Orbit already uses that for Edit Current Note. The existing
editing binding is retained instead of creating two commands on the same key.
The action test checks both bindings independently.

This closes these action aliases, not the entire browser audit. Automatic,
vertical and horizontal inline editor layouts still require implementation and
unsaved-draft navigation handling. Remaining view/focus aliases must be evaluated
against Orbit's established navigation bindings rather than blindly overwriting
them. The new packaged test also checks panel initial modes, normal-mode reset,
cancellation and editor isolation. Its 336.16.12 result is pending.

Verification on 336.16.12 found that Move deck lacked the workspace-command
attribute, so neither the native command dispatcher nor renderer shortcut could
reach it. The button is now registered. Both `browser-action-shortcuts.ts` and
`browser-go.ts` passed serially on **336.16.14**, exit 0, in
`/tmp/orbit-browser-panel-keys-ui-fixed.log`. The tests cover all new initial
modes, ordinary-mode reset, deck/export opening, retained Edit note binding,
editor isolation and existing Cards/Notes navigation with selection retention.

### Inline editor layouts — December 2

The browser now offers Dialog, Automatic, Right and Bottom editor layouts using
its stock Select. Automatic places the shared note form on the right on wide
windows and below the results at narrower widths. The inspector is replaced while
editing. Formatting, media, cloze, templates, tags and preview reuse the existing
note form. Switching between inline layouts preserves the same mounted draft.

Selecting another row or leaving the browser checks unsaved changes before changing
the editor target or route. Keep editing cancels the pending transition; discard
continues it. Saving after cancelling navigation stays in the browser. A separate
Dialog option retains the previous editing workflow; switching to it from a dirty
inline form is also guarded.

Packaged build **336.16.25** passed `browser-inline-editor.ts` (layout geometry,
inspector replacement, row-switch cancellation/discard, route cancellation/discard,
saving and dialog fallback). Screenshots at `/tmp/orbit-inline-editor-right.png`
and `/tmp/orbit-inline-editor-bottom.png` were inspected, and duplicate inspector
and cramped properties-column issues found in the initial build were corrected.
Existing browser action shortcuts also passed on this build. The new test is part
of the Mac manifest. Remaining browser work: view/focus shortcut audit and final
integrated verification. This does not claim the full final release suite passed.

Final focused rerun on **336.16.29** passes both `browser-go.ts` and
`browser-inline-editor.ts` (`/tmp/orbit-inline-editor-go-final.log` and
`/tmp/orbit-inline-editor-ui-final.log`). The browser Go regression exposed a
missed resize event: the new guarded dispatch callback caused workspace listener
subscriptions to churn. Both workspace/browser-navigation hooks now use named
React Effect Events and stable subscriptions. Compact drawer navigation passes
again. Format, lint and all eight typecheck tasks pass in
`/tmp/orbit-inline-editor-final-check.log`. The packaged reviewer/edit/save check
also passed on 336.16.25 with no Python/Qt processes.

### Toolbar consistency and sidebar simplification — December 2

At the user's request, Browse collection no longer includes the sidebar filter
input. Its filter-only native menu item, keyboard binding and filter state were
removed, and focus restoration targets the source tree. Deck/tag branches, context
menus, branch dragging and the Focus Browser Sidebar command remain. This is an
intentional product choice relative to Anki's sidebar filtering.

The main browser toolbar now uses the stock default 36px Select/Button sizes to
match its InputGroup. It previously mixed 32px scope/filter controls with 36px
search/columns controls. No component-painting CSS was added. The toolbar test
checks equal heights, aligned tops and matching corner radii on rendered controls.
Sidebar tests now navigate disclosure controls rather than relying on the removed
input.

Build **336.16.33** passes `browser-toolbar.ts`, `browser-sidebar.ts` (including
management, branch dragging and Undo) and `redesigned-workspace.ts`. Format, lint
and all eight typecheck tasks pass. Logs: `/tmp/orbit-toolbar-consistency-ui-final.log`,
`/tmp/orbit-sidebar-no-filter-ui-final.log`,
`/tmp/orbit-sidebar-no-filter-workspace-final.log` and
`/tmp/orbit-toolbar-consistency-check-final.log`. Rendered toolbar evidence:
`/tmp/orbit-toolbar-aligned.png`.

### View/focus shortcut audit — December 2

Compared the shortcut declarations in pinned
`anki-26.09.4/qt/aqt/forms/browser.ui` with Orbit's shared browser bindings,
native Workspace/Go/Edit/View menus and renderer command targets.

| Pinned browser action                                                                             | Orbit behavior                                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Switch Cards / Notes                                                                              | Cmd/Ctrl+Alt+T, native Workspace command, and visible mode control all use the same selection-converting search transition.                       |
| Focus search / result list                                                                        | Cmd/Ctrl+F / Cmd/Ctrl+Shift+L; retain submitted and unsubmitted search text.                                                                      |
| Focus sidebar                                                                                     | Cmd/Ctrl+Alt+L and native Go command; retains Orbit's existing binding.                                                                           |
| Filter sidebar                                                                                    | Removed at the user's explicit request; no orphaned command remains.                                                                              |
| First/previous/next/last result                                                                   | Alt+Shift+Up / Alt+Up / Alt+Down / Alt+Shift+Down, native Go commands and inspector controls. Home/End remain available for grid/text navigation. |
| Edit current note / new note                                                                      | Cmd/Ctrl+Shift+E / Cmd/Ctrl+N. Orbit preserves these existing bindings rather than replacing them with Anki's conflicting shortcuts.              |
| Export selection                                                                                  | Cmd/Ctrl+Alt+Shift+E; preserves the Edit current note binding.                                                                                    |
| Undo/Redo, window close, zoom and full screen                                                     | Native Edit/View/Window menus. Zoom applies to the workspace rather than introducing a second editor-only zoom scale.                             |
| Selection, copy, tags, note type, delete, move, scheduling, flags, mark, bury, suspend, card info | Shared action bindings and native Workspace commands; covered by the action, toggle, Go and menu-history suites described above.                  |

The mode-switch command is disabled while editing or a batch operation/panel is
active. The packaged action test checks checked-row conversion in both directions
and confirms the shortcut leaves a copy-note dialog and its underlying mode intact.
Shortcut keys need not match Anki where Orbit already uses a different command;
the corresponding operations remain reachable from visible controls and menus.

Build **336.16.36** passes the shared action-key suite including mode conversion
and editor isolation (`/tmp/orbit-browser-view-keys-ui-final.log`). The December 2
workspace regression after the browser changes also passed all eight tasks in
`/tmp/orbit-dec2-workspace-after-browser.log` (1m17.131s). These are not a claim that
the complete Mac release manifest has run on this build.
