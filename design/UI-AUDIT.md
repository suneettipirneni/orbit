# Orbit screen audit

**The minimal browser and split deck library are the strongest foundations.** Both let the learner scan rows, select one, and act on its content without losing their place. At wide widths the inspector docks flush against the right workspace edge, from the toolbar to the bottom. It shares its header, dismiss button and scrolling body with the compact drawer. At smaller widths, let the table take the window and open the same details in a right drawer. The current desktop threshold is 1,200 CSS pixels.

[Open the illustrated screen catalog](review.html)

## November 30 collection and workspace pass

The study queue can sort by workload while keeping children with their parent deck. Filtered results show full deck paths, so two subdecks named “Stars” remain distinguishable. The browser keeps question text and due dates together in compact Cards view, and keeps the sort field, note type, and card count together in Notes view. Bulk actions sit directly above the selected rows. [Deck queue](evidence/workspace-system/deck-sort.png) · [Card selection](evidence/workspace-system/browser-selection.png) · [Compact Notes view](evidence/workspace-system/notes-compact.png)

The template catalog distinguishes a rendered field sample from template source. Its list aligns template and note counts in separate columns. Collection media uses the same display switch and compact filter control. At 320px, a full filename such as “equilateral triangle.png” fits beside its type and size. Electron checks exercised sorting, hierarchical search, keyboard focus, view switching, media references and pagination using a collection with 34 cards and 14 files. [Template list](evidence/workspace-system/type-list-compact.png) · [Media inventory](evidence/workspace-system/media-list-compact.png)

The stock reviewer presents the question, revealed answer, and four scheduler intervals in its own window. At 640px and below, stock card content uses the full canvas width with a reading gutter. Long passages, scrollable tables, inline media, typed answers, cloze and image occlusion are covered in the [review content gallery](evidence/review-content/index.html). At 400 × 570 the deck and queue counts share one toolbar with edit, more and end-session actions. At 1440 × 850 the toolbar and grades align with the 720px reading column. Revealing a stock answer brings in the answer text and grades together. System reduced motion removes these transitions. [Answer and ratings](evidence/workspace-system/answer.png) · [Compact reviewer](evidence/workspace-system/fitness-answer-compact.png) · [Completed session](evidence/workspace-system/review-complete.png)

The offline gallery contains 98 full-resolution screenshots captured during this pass across the workspace, editor, reviewer, collection tools and advanced Anki windows. Every image decoded with networking disabled. Section navigation fit at 320, 390 and 1360px. [Open the gallery](evidence/workspace-system/index.html) · [View the overview](evidence/workspace-system/overview.png)

## Concept comparison for each implementation slice

[Inspect the side-by-side screenshots](comparison.html). Each row identifies the running state, working controls and outstanding differences. The preserved [previous editor](evidence/note-editor-before.png) shows where the initial implementation lost the concept’s hierarchy and tools.

1. Open the relevant concept and the previous runtime capture. Match selection, populated fields, window width and the enabled action wherever possible.
2. Exercise the normal entry point with a disposable collection. Capture the changed state and its adjacent state, such as reveal, save, discard, drawer dismissal or restart.
3. Compare the renders at the same display scale. Inspect control inventory, grouping, labels, field and media treatment, toolbar focus, footer position and keyboard access. Use native and compact captures where the layout changes.
4. Fix omissions in the active slice, repeat the interaction and replace the evidence with the verified capture. Record remaining differences alongside the images.

The authoring test runs in `pnpm test`. The native test runs with `node apps/desktop/test/smoke.ts` after `pnpm build`. Both print the capture directory. Fresh screenshots require visual inspection before updating this comparison.

This pass restored editor context, formatting, image attachments and tag chips. The second pass exposed a disabled initial toolbar in Qt and a review counter row that consumed nearly half the window. The native smoke now verifies initial field focus and formatting availability. The final captures show the compact review header, real scheduler intervals and enabled Save action. Further bulk actions remain open. Sync, import/export, profile management and the other native tools remain represented by their concepts in the catalog.

### Repeat note entry

The [concept and native renders](comparison.html#repeat-entry) show the point immediately after adding a note, with an empty Front, a pinned Back and a retained tag. The initial implementation placed the pin beside the source tools and the save count at the far edge of the title row. In the final layout, the pin sits beside its field name and the confirmation sits beside Add note. At 320 px the Close action, Keep adding checkbox and Add note button share the footer.

### First-field duplicate inspection

The [concept and desktop captures](comparison.html#editor-duplicates) place the saved answer between the question and the editable answer. Orbit keeps a single formatting toolbar for the active field. The compact capture exposed three rows of header controls. At 320 px the revised editor puts deck and note type side by side, so the full question, expanded match and save action can share the viewport. The wide comparison caps the width of metadata labels to keep each value beside its label.

### Browser color and density

The [desktop and compact renders](comparison.html#browser-colors) show how color carries across the deck library, card grid and editor. The grid keeps 26 px rows and fits 21 complete rows at 1280 × 720. A deck keeps its color in the library, grid and inspector. Each scheduling badge pairs a word with a dot. Selected rows use a full-width sky tint so they remain distinguishable from tags.

The first render clipped deck names and gave Front and Back the same accent. The deck column now has 128 px, and the field markers use indigo for Front and teal for Back in both the inspector and editor. The Find and Replace concept paired old and new text. Comparing it with the first render exposed a missing substitution summary. The finished panel shows the two strings beside the scope and note count. The 320 px drawer retains both footer actions.

### Library, browser, editor and statistics cleanup

The library gave zero counts the same filled background as available cards and repeated the selected deck’s total in three places. Only nonzero study queues now receive a tint. A single availability breakdown shares the inspector with subdecks, card browsing and deck statistics. The compact shell puts the three main destinations on one line and collects secondary desktop commands under More.

In the browser inspector, the due date now sits with deck and state. The editor uses field labels above the editing surface and groups formatting tools by function. Static deck and note-type values are plain text in an existing note. New-note destinations retain their selectors. [Compare the library before and after](comparison.html#workspace-cleanup)

The Statistics concept places scope, review outcomes, daily history, calendar and forecast together. The working report uses the engine’s eligible-review denominator and scheduled due counts. The calendar’s selected day exposes its exact count and elapsed review time. The comparison uses a disposable collection with 45 days of simulated review history. [Compare the report with the concept](comparison.html#statistics)

### Deleting notes from a selection

The native browser capture uses three checked cards from Japanese notes with reverse templates. The confirmation counts all six cards, identifies the three unchecked siblings, and lists the note titles alongside their card counts. At 1280 px the trash button fits on the same strip as the other batch actions. The compact capture uses Notes mode at 320 px with both footer actions visible. [Compare the selection and confirmation](comparison.html#delete-notes).

### Scheduling from the card grid

In the bulk-action concept, the selected count and commands share one strip above the rows. Adding Scheduling initially pushed Clear selection onto a second line at 1280 px. A labeled clear button beside the count restores the single-line toolbar. The wide panel shows four learning-state totals, fields for the chosen operation and a fixed action footer. At 390 px the same form opens in the compact drawer. The browser test also submits a grade at 320 px. [Compare the desktop and compact captures](comparison.html#schedule-and-flag).

### Card grid and saved searches

The supplied grid references informed the pinned question column, aligned filter conditions and rectangular cell selection. Linear’s interface refresh informed the quieter sidebar and separation between workspace actions and list controls. [Linear’s design notes](https://linear.app/now/behind-the-latest-design-refresh)

The first native capture clipped long questions on the selected row. The compact browser test also found pinned cells intercepting clicks intended for the saved-search drawer. Questions now wrap to two lines, and the grid has its own stacking context. The second comparison tightened numeric headers and gave the cell range a continuous outline. The final test covers collection-wide sorting, sticky headers, horizontal pinning, range copy, checkbox ranges, nested filters, empty results, and saved-search editing in the compact drawer. [Compare the grid concept and runtime captures](comparison.html#card-browser)

### Card and note browser

The desktop comparison exposed an omitted Cards and Notes switch, front fields hidden when they matched the title, and due information confined to the inspector. The corrected table shows each card’s due date or new position and sorts through Anki before pagination. The Notes view shows one row per note with a sibling count. The native smoke edits a reversed note and follows both siblings from the compact drawer. [Compare the browser captures](comparison.html#card-browser).

### Moving selected cards

In the first capture, indentation alone distinguished subdecks and the footer gave no full destination path. The final picker has expandable branches, searchable full paths, and a header that names the chosen subdeck. The native screenshots show two checked cards and the same destination before and after resizing. Web automation also selects cards across two pages and exercises the picker at 390 px. [Compare the bulk action concept with the running app](comparison.html#move-cards).

### Bulk scheduling and flags

The toolbar now includes Suspend, Bury and Flag beside Move deck. The two scheduling menus expose explicit restore actions for mixed selections. Flagged questions show their color in the results and their label in the inspector. The native test assigns a renamed blue flag, moves the checked cards and verifies the flag after reopening the collection. At 390 px the first capture clipped the due and deck values. The compact layout now keeps the note type in the inspector and gives those two table columns room to wrap. The compact test opens the menu by keyboard, checks its bounds, and applies and reverses all three actions. [Compare the scheduling and flag controls](comparison.html#schedule-and-flag).

### Bulk tagging

The tag panel counts source notes and shows when changes also affect unchecked siblings. In the first capture the active mode was white, the Move deck button stayed blue during tag editing, and unselected tags showed a plus sign in Remove mode. The final pass highlights Tags, uses a sky-blue mode indicator and pairs tag icons with note counts. Choosing a parent in Remove mode marks its descendants before applying the change. [Compare the tag-panel concept and running app](comparison.html#bulk-tags).

### Editor fields and Card info

The editor comparison revealed missing field-level controls. The running editor now groups each field name, editing mode and expand control in one header. Expanding a field keeps its draft, media, shared toolbar and footer available. The browser test restores the other fields with Escape and saves the attachment. The media tools insert Anki sound references and let the author preview the recording or video in the field. [Compare the editor and its concept](comparison.html#add-note).

The previous Card info repeated the question in the identity strip, card and note fields. The review log and its statistics appeared in separate panels. In the revised view the question and answer lead, followed by the schedule and FSRS estimates. One period control applies to both review totals and individual events. Note details discloses the raw fields, IDs and preset. Compact testing revealed Anki playback markers in the answer text. The corrected view shows the image inline and exposes audio and video through an attachment disclosure. [Compare Card info before and after](comparison.html#card-info).

### Review session completion

The first desktop capture revealed that Anki’s overview could paint above Orbit’s summary. Switching the review window between two separate, full-size views fixed the overlap. The final capture shows one Again and one Easy rating for a single card. The native test verifies the question and answer after undo, the persisted review history after restart, and the disabled Undo action after a newer collection change. [Compare the session screens](comparison.html#session-completion).

## Findings to resolve before implementing the concepts

| Priority | Visible evidence                                                                                                                                                                                                                                   | Change and acceptance check                                                                                                                                                                                                                                                                     |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | The one-way sync image shows Download selected, an enabled destructive action, and a service called Orbit Cloud. Its neighboring sync image names AnkiWeb.                                                                                         | Name the actual endpoint. Show a neutral choice on entry, identify the copy being replaced after selection, and enable confirmation only then. Use counts or a backup path only when available from the real operation. Check both directions in a disposable profile.                          |
| High     | The compact browser’s white Add note label sits on a considerably brighter blue than the same action in the library.                                                                                                                               | Use the shared primary fill for buttons. Reserve light sky blue for selected surfaces with dark text. Verify computed colors on normal, hover and focus states when the custom browser lands.                                                                                                   |
| High     | The original question window has Mac traffic lights plus a second Close control. The answer switches to Windows chrome, moves the prompt, changes the counters and gives Good the strongest emphasis. The completion still shows grading controls. | Use the revised front/back pair for a single window. Keep question, counters and footer anchored. Present four equally weighted ratings with intervals from the scheduler. Replace the entire rating footer on completion. Test custom template typography, a long answer and a second display. |
| High     | Empty library art has zero cards and three pinned decks from a different collection. Study deck still looks available. The full library concept offers Show answer beside a deck-level summary.                                                    | Bind pins and counts to the open profile. On an empty deck offer Add first note. Keep the reveal action in the separate viewer, where it refers to a specific card. The implemented deck workspace follows those action boundaries.                                                             |
| High     | The options image presents difficulty, stability and retrievability as editable preset values. The tools image allows missing media files to be selected beside Delete selected files.                                                             | Use the backend’s real setting schema. Put card memory state in Card info. Give missing files a locate/restore workflow and unused files a cleanup workflow with a scoped selection. Test both conditions separately. [Anki deck options](https://docs.ankiweb.net/manual/deck-options)         |
| Medium   | The browser inspector repeats the selected question as a heading and a Front field. The same selected row is also checked for batch work.                                                                                                          | Use one prominent field value. Give row highlighting the single-record meaning and checkboxes the bulk-action meaning. Clicking a checkbox should update the batch toolbar without opening a detail drawer.                                                                                     |
| Medium   | The minimal editor has a single shared formatting strip, but oversized field text, tall inset boxes and two platform title bars make a two-field note fill the frame.                                                                              | Retain the shared strip and real field labels. Use content-sized fields, native title chrome, compact labels and a single save action. Test six fields, right-to-left text, an attachment and a narrow window.                                                                                  |
| Medium   | The library’s Astronomy drawer names five subdecks while its underlying table and count show two. The uncluttered browser shows nine results but the title says 24 cards without distinguishing matches from collection size.                      | Drive list, detail and overlays from one selected ID and result set. Label the filtered count separately. Validate with a real nested deck, a filter that removes the selected item, and an edit from a separate window.                                                                        |

## Visual evidence

The first user reference puts roughly eleven named rows between the table header and footer. The minimally styled browser uses fewer, taller rows with repeated bold question text. Keep the reference’s calm separators and compact controls. Reserve stronger weight for the current object and let a long prompt use a second line. The second reference shows how a selected row and the associated action can remain visibly connected. The third reference’s preview grid is a good fit for media and templates, where the thumbnail identifies the object.

Sampled fills below are modal RGB pixel values within the filled part of each PNG button. The ratios compare that fill with pure white. These measurements identify a visual discrepancy in the artwork. They do not establish a product-wide accessibility result.

| Sample                           | Fill      | Contrast with white |
| -------------------------------- | --------- | ------------------- |
| Minimal card browser, Add note   | `#00A2FC` | 2.77:1              |
| Deck library, Add note           | `#0073A8` | 5.23:1              |
| Minimal editor, Save changes     | `#0079BB` | 4.72:1              |
| Implemented shared primary token | `#0675A8` | 5.10:1              |

For compact button labels the relevant minimum is 4.5:1. Keep the saturated sky hue through the brand mark, selected-row edge and focus ring while using the deeper fill under white text. [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

## Screen dispositions

| Screen family                     | Keep                                                                                                   | Correction or proof needed                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deck library, expanded and rail   | Numeric columns, one highlighted row, local counts and next action.                                    | Keep the inline panel at wide widths. Derive the small drawer from the same detail component. Verify focus, selected row, scroll and search survive dismissal.                                      |
| Deck creation                     | One named input, hierarchical example, primary commit paired with Cancel.                              | Exercise duplicate names and empty path components. Keep the error attached to the input.                                                                                                           |
| Card browser and bulk changes     | Minimal results table, contextual batch toolbar and separate preview command.                          | Preserve filters, saved searches and keyboard selection. Show exact scope and a real destination before moving cards.                                                                               |
| Reviewer and session completion   | Revised stable title, prompt position, footer and four interval labels.                                | Close the session cleanly and distinguish number of answers from unique cards. Preserve embedded card HTML, CSS and media in the viewer.                                                            |
| Preview and card info             | Distinct front/back controls, a dated review log and visible intervals.                                | Preview art still contains full library navigation. Preview belongs in its own window. Give an unavailable memory metric an explicit empty state.                                                   |
| Note editing and field management | Shared toolbar in the minimal editor, ordered field list beside field properties.                      | Clearly state that changing a field definition affects the note type. “Sticky” concerns adding successive notes. Derive labels from each note type.                                                 |
| Image occlusion                   | Mask handles, selected mask row and corresponding label form a legible editing loop.                   | Use the two real study modes, Hide All, Guess One and Hide One, Guess One. Ensure a keyboard user can identify and edit the same mask.                                                              |
| Template grid and editor          | Front/back examples in the grid. Template source and its rendered result belong together.              | Render the example through the same engine as the viewer. The wide grid shows raw cloze markup as the card front. The revised drawer includes a proper hidden answer. Show actual template counts.  |
| Media library                     | Thumbnail identifies the selected asset. The compact inspector keeps its filename and usages together. | Show usage links from the collection. Show audio length, a waveform or replace-file affordance only with supporting data and functionality.                                                         |
| Statistics                        | Date range and scope sit above the charts. The numeric summary complements the stacks.                 | Use one rating palette throughout. Qualify the retention denominator, include time units and test a zero-review period.                                                                             |
| Deck options and filtered study   | Preset usage is visible. The filtered query, count and examples can be checked before creating a deck. | Separate preset-wide and deck-only values. Show the true filter order, limits and terms. Display an actual search error beside the expression.                                                      |
| Import and export                 | Mapping and preview share rows. Export scope is visible before committing.                             | Choose one input file and branch by format. The text importer currently suggests adding an optional package to the same import. Use actual backend-supported formats, scheduling and media options. |
| Sync and full-sync conflict       | Distinguish collection and media progress. Place devices side by side for the direction decision.      | Connect status to the actual account and server. Test cancelled, offline, authentication-required and one-way states before offering custom sync UI.                                                |
| Profiles and backups              | Profile identity and backup timestamp help distinguish files.                                          | Keep Restore in an explicit confirmation step. Label whether media is included from the selected backup's contents.                                                                                 |
| Preferences and add-ons           | Settings grouped by task, add-on version and enable state adjacent.                                    | Read keyboard shortcuts from the active OS command map. Differentiate installed, last tested and unknown compatibility. Verify against the actual runtime version.                                  |
| Collection tools                  | Issue type and affected object appear together.                                                        | Separate check results from repair actions. Files already missing from disk cannot be removed as unused media.                                                                                      |

## Review boundary

All generated PNGs in the catalog were inspected as screen concepts. The supplied references guide density, grouping and object selection. The wide panel, compact drawer, sidebar rail, keyboard shortcuts and independent windows need runtime evidence. The native smoke test checks the inspector’s top, right and bottom edges, closing and reopening it from the list, and keyboard focus after compact drawer dismissal. See the [wide inspector](evidence/library-wide.png) and [compact drawer](evidence/library-compact.png). The static UI Harmony rule runner identifies 88 contextual checks on a screenshot. A screenshot alone leaves behavioral, assistive-technology and observed-user criteria open.

The wide/detail and narrow/drawer pattern uses a single selection model. The [shadcn Drawer](https://ui.shadcn.com/docs/components/base/drawer) provides the edge attachment, overlay and header reference. The implemented [wide card browser](evidence/card-browser-wide.png) and [compact card drawer](evidence/card-browser-compact.png) keep Edit note and Preview in a shared bottom action area. The desktop test scrolls the inspector at a 260 px window height and checks both actions stay in place. Edit note now opens the [implemented note editor](evidence/note-editor.png). Its fields follow the note type and share a formatting toolbar. Open in Anki exposes the native editing tools.

## Card browser and filtered decks

The desktop browser now uses one title bar and a full-width toolbar. Deck, Tag and State open a compact filter beside the trigger. Column headers expose the same operator and value controls. The advanced Filters dialog supports nested groups. At 1280 × 720, 21 complete 26 px rows fit with the sidebar collapsed and the inspector open. The grid meets the inspector at a shared edge, shows tags in cells and keeps pagination at the bottom. In the inspector, property values share a left edge and note fields have distinct reading areas. The compact drawer retains its footer actions.

The filtered deck builder places its expression and card preview beside the deck settings. Each search has an independent limit and ordering. The preview lists the real scheduled selection and offers column controls. At 320 px the settings follow the bounded preview in document order. Statistics places the review-history chart beside the retention breakdown above the response table. The same chart and breakdown stack on compact screens. The desktop and compact captures appear in the [concept comparison](comparison.html#filtered-builder).

## Backup manager

The manager reads the open profile’s backup folder and retention settings. The 27 px rows keep timestamps, filenames and sizes on one line. Selecting a row opens a comparison against the live collection. The inspector shows the media-file count from the selected archive and groups Restore and Open folder in its footer. The compact drawer uses the same comparison. Restore asks for confirmation with the selected filename and profile.

### Statistics and collection tools

The compact dashboard reference places a trend, its breakdown and the underlying rows in one viewport. Statistics now keeps deck and date controls on one line at desktop widths. Daily totals sit directly below review history and retention, with the four rating counts and study time aligned by day. Review responses, calendar and forecast remain available. The daily table scrolls independently at narrow widths.

The integrity concept places four check commands above one results surface. The implemented screen keeps that arrangement, reports actual scan times and uses the result tabs for counts. Anki’s scanner supplies separate missing and unused file lists. Only unused files have selection boxes. The native test opens matching notes from the missing and duplicate results, restores a trashed file, and verifies the two empty-card cleanup choices.

### Sync

The implemented screen follows the concept’s account strip, local collection counts, profile settings and timestamped activity. Collection timestamps and status come from Anki. A completed media transfer appears as a separate event. The desktop view keeps counts and settings beside each other. At 390 px they stack and long activity messages wrap within their rows. The native engine handles credentials and asks for the direction of a full sync. The comparison includes the actual conflict dialog shown when both clients have changes.

### Import and export

The export concept overlays the library so the selected deck stays in view. Orbit’s modal groups file type, scope and format-specific options in that order. The scope count includes child decks. On compact screens, format extensions sit under their names and inclusion options form one column. The native save dialog owns the final filename and location.

Orbit’s text importer now follows the concept’s file summary, settings, field mapping and content preview. Mapping rows pair each destination with its source column and first sample value. Raw and mapped views use Anki’s parsed rows. The implementation reports skipped records after the engine processes the file. On compact screens, settings use two columns, tables scroll horizontally, and the action footer stays in view. Deck packages retain the native import dialog.

### Collection media

The concept gives most of each tile to the attachment. The live grid keeps filenames and sizes beneath the previews, with the selected diagram enlarged against the right edge. In the first desktop capture, all worksheets showed the same file icon and the audio tile offered no way to recognize the clip. Plain-text excerpts and sampled PCM WAV waveforms now distinguish those assets. The page count and navigation sit at the bottom of the grid workspace. The inspector shows dimensions for decoded raster images and identifies the decks and note tags associated with the selected file. Its footer keeps View notes and Replace file together in both layouts.

### Card template editor

The concept places editable source beside a card rendered at a chosen device width. The desktop editor uses that arrangement with line numbers, field insertion, syntax colors and an independent front/back preview. The source and preview stack in the compact capture. An early compact build shrank the card’s CSS viewport to the available column width. The revised preview scales the selected device viewport to fit, preserving its line breaks. Saving the shared template returns to the note draft.

### Note type fields

The concept places a selectable field list above settings for the active field. The first desktop capture put every input below its label. Aligning desktop labels and inputs on the same line shortened the dialog and kept the deck library visible around it. Each 28 px row shows the field name, font size and family. The sort marker follows the selected sort field through reordering. At narrow widths the labels stack over their inputs, the settings scroll, and Cancel and Save stay in the footer.

### Note types and templates

The concept pairs front/back examples in each tile and puts the selected type’s fields in the inspector. The first native capture fit three columns beside the inspector at 1280 px, cutting off both sides of short cards. Widening the tiles gives the same window two columns. A typed-answer example now shows the answer text, and an image field shows its collection thumbnail. Types without a saved example label their template formats. The compact drawer keeps Add note and Edit template visible at 320 px.

### Card type order

The template editor keeps its source and live preview side by side while the card type selector opens a separate management dialog. The list aligns position, template name and existing-card count in 28 px rows. In the first desktop capture the move arrows sat beside the name input. They now sit in the list toolbar alongside Copy and Remove, leaving a full-width name input. The save confirmation names each removed type and gives its affected card count.

### Organize deck

The organizer uses the deck drawer concept’s flush right edge and aligned counts. Its preview lists each affected subdeck beside its card count. The desktop queue uses 27 px rows. At 1280 px the parent path and available-card count fit beside the drawer with the sidebar expanded. At 320 px the same fields and preview occupy the drawer, with Cancel and Save changes anchored at the bottom. Saving reveals the changed branch in the library, including when search or a collapsed ancestor previously hid it. The [wide inspector](evidence/organize-deck-wide.png) and [compact drawer](evidence/organize-deck-compact.png) show the same draft.

### Custom study

The concept keeps the source deck selected while study mode, card state and tag rules share one right panel. In the desktop build, the controls align beside their labels. On compact screens labels stack, and a summary keeps active tag rules visible while searching. During the first 320 px audit, the shared 340 px table minimum clipped the rule column. The corrected tag table measures 267 px inside the drawer, and the browser test checks for horizontal overflow after a live resize. The native desktop test uses the Workspace menu, captures both sizes with the same draft, creates a two-card session, and opens it in the independent reviewer. [Concept and running screens](comparison.html#custom-study)

### Workspace redesign

The card browser now fits 22 complete 26 px rows at 1280 × 720 with the rail collapsed. The selected question heads the inspector, with the answer immediately below it. When a Basic note repeats the question verbatim, the Front field remains accessible through a disclosure. Text and a colored dot identify each scheduling state. Topic chips and deck glyphs distinguish subjects within the grid.

The library puts its four metrics on one baseline. The editor uses a single writing surface with dividers between fields and a blue focus outline. The first native captures included loading and resize frames, so the capture driver now waits for a paint before recording evidence. The comparison includes the generated browser concept, the previous implementation, the updated screens and three attributed product screenshots. [View the visual comparison](comparison.html#minimal-workspace)

### Study workspace and Inter

The overview now earns its space with scheduler data. Its seven-day chart switches between upcoming cards and completed answers, and its workload list opens the selected deck. The selected deck’s inspector breaks its available cards into new, learning and review. The browser adds one-click scheduling views. At 1280 × 720 with the navigation collapsed it fits 20 complete 26 px rows. The narrow detail drawer retains its action footer.

The editor renders actual unsaved fields, templates and media in its live preview. A browser check confirms that Inter Variable has loaded locally and is the workspace body font. Another test flips the draft to its answer and reads the rendered answer from the isolated iframe. [Running app and concept comparison](comparison.html#study-workspace)

### Shared controls and dashboard

The [Electron captures and reference](comparison.html#component-foundation) show the deck library, selected card inspector and three toolbar states. The top highlight and short shadow distinguish actions from adjacent data cells. Pressing the primary removes the gradient and insets the edge. Keyboard navigation adds a separate outline. The compact inspector keeps its primary and secondary actions visible at 320 pixels. The workspace search opens with Command-K or Control-K and supports filtering and Enter to navigate.

### Workspace titles and secondary actions

The [before-and-after captures](comparison.html#workspace-actions) pair the same deck library and editor layouts. At desktop density, the 22px screen title drew attention away from the selected deck and the authored question. Screen titles now use Inter Semibold at 18px with a 24px line height. The pencil tile beside Add note scales with the heading. Collection totals retain their own 24px metric style.

New deck, Cancel, Preview and Options use the same flat off-white gray fill. Hover and press darken that fill. Sky-blue primary actions retain the highlight, lower edge and press feedback. The Electron test checks computed fills, shadows, gradients and translation during interaction, plus the visible keyboard focus outline.

Card info, Statistics, Collection media and the library now share the same view-switch control. The Card info and Statistics summaries use a shared metric group. Card info gives Edit note and Preview the same action hierarchy as the browser inspector.
