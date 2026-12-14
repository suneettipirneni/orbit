# Orbit design system

Orbit is a keyboard-first Mac study workspace. Start with the controls in `packages/ui` and the interactive [component guide](brand-guide.html). A window should make the next action obvious while keeping the current collection, deck or card in view.

## Appearance

Dark is the default. Settings → Workspace → Appearance offers Light, Dark and System. The Mac preference belongs to the app and persists across profiles and launches. System follows macOS. In the browser, use the sidebar appearance switch. The browser stores its own choice for this origin.

The fixed Mac sidebar uses the system sidebar material. It follows window focus, with a light tint in both themes and higher contrast labels over the blur. Keep the reading canvas and separate study windows opaque. Use solid chrome for the compact drawer, browser, Reduce Transparency and Increase Contrast.

| Role                        | Dark    | Light   |
| --------------------------- | ------- | ------- |
| Sidebar and secondary panes | #111215 | #F6F7F9 |
| Work area                   | #17181B | #FFFFFF |
| Popover and dialog          | #1F2024 | #FFFFFF |
| Main text                   | #EFF0F3 | #171D27 |
| Supporting text             | #A4A6B0 | #596476 |
| Primary button              | #096BDC | #0966D8 |
| Focus and links             | #58AFFF | #0966D8 |
| Selection                   | #152F50 | #DFEDFF |

Use `foundations.css` for palette values, `theme.css` for roles, geometry and elevation, and `study-ratings.css` for the four ratings. A filled action uses white text on blue. Focus and inline links use a separate blue for contrast. A selected row has a continuous tint. Use solid blue with white ink for the active sidebar destination. Color the inactive symbols by task, keeping labels neutral. Keep separators quiet and reserve deep shadows for floating controls. Use 4 px spacing increments and 8 px control corners.

## Type and content

Use the native Mac system family, with bundled Inter and system sans fallbacks. Write short labels in sentence case. Name an action after what happens when someone chooses it. Explain the result of a destructive action before asking for confirmation.

| Role    | Size and line height | Use                                                                       |
| ------- | -------------------- | ------------------------------------------------------------------------- |
| Display | 26/32, 600           | Next deck, report totals and session summary                              |
| Title   | 18/24, 600           | Screen headings                                                           |
| Page    | 16/24, 550           | Dialog titles                                                             |
| Object  | 15/22, 550           | Window titles, inspectors and reports                                     |
| Section | 13/20, 550           | Related controls and section labels                                       |
| Reading | 15/21                | Answers and editable note fields                                          |
| Control | 13/20                | Labels, actions and compact browser rows                                  |
| Caption | 12/16                | Units, dates and secondary details                                        |
| Prompt  | 26/36, 500           | Stock reviewer, 21/30 in narrow windows and 18 px for a revealed question |
| Prose   | 16/24                | Long review text                                                          |

## Components and interaction

- Use the default 32 px button, search field and select together. Use 28 px controls for secondary actions. Give icon buttons accessible names. Keep hover, selection and keyboard focus distinct.
- Use `PaneHeader` for a title, optional count and local controls. Use `ViewSwitch` for exclusive views of one data set. Use tabs for separate panels and navigation for settings sections.
- Use `KeyHint` to show working shortcuts. ⌘K opens commands, pages, decks and card search. In the library, / focuses Find deck. Up and Down move between search and the deck list. Return opens details.
- Pair the next session with today’s totals above a full-width study queue. Place the week chart below the queue. At 700 px or less, stack the session and totals. Let the queue drop secondary columns as available space decreases.
- Use `DeckCover` with the same deck tone in the session, list and inspector. Reserve the large cover for the next session. Keep the deck name visible at both sizes.
- The session offers first-note creation for an empty collection. When no cards are due, show the finished state. Count only top-level decks in collection totals. Hide the suggested session while inspecting a deck.
- Compact rows start at 32 px. Reading rows start at 56 px, with an answer below the question. Request answers only when shown and retain selection when the row height changes.
- Use `ReadingCard` in the inspector to group a prompt and its fields. Use `RatingMark` in the study controls and summary. Always pair marks with a label.
- Keep question and answer together in the inspector, followed by properties and recent history. Long content scrolls independently of edit and preview actions. Pin column labels and use tabular figures.
- Use `ProgressRing` with a visible value for true retention. Count active days from dates with one or more answers. Use the selected date range and deck for both metrics.
- Collection maintenance can collapse independently. Keep Sync and Settings in the desktop footer. A pinned deck with available cards offers a direct study action on hover and keyboard focus.
- Pair scheduling marks with text. Pair ratings with labels, icons, intervals and keyboard hints. Retention bars use eligible reviews within each cohort. An empty cohort has no percentage.
- Apply the study palette only to unmodified stock templates. The isolated frame in `packages/anki-renderer/frame/study-face.css` follows the host color scheme. Keep authored templates, user fonts, math and code formatting intact.

## Motion and deck identity

- Show the last seven local study days in order. Fill a day for at least one answer and outline the current day. Hover, drag or use the arrow keys to inspect a day’s review count and time. Use the planet on first use and when caught up. Celebrate a finished session with recorded answers once, keeping an early exit resumable.
- Use the canonical deck path for artwork. Use the root deck’s automatic artwork until a cover is saved. New deck, the session cover and the inspector’s Customize deck action share a live preview with paper patterns, scientific motifs, landscapes, colors, subject symbols and title styles. New deck saves an explicit choice with the deck and otherwise keeps automatic inheritance. Print the current deck name only on large covers and keep the subject symbol visible at small sizes. Save by deck ID. Subdecks inherit the nearest customized ancestor across the queue, pins, search, inspector and reviewer. Reset restores inheritance after Save. Small covers omit the fine sky details.
- Use `PhaseBar` beside exact counts. Today and the inspector show the mix of available cards. Queue rows use the whole deck as the denominator, leaving unavailable cards neutral.
- Give press feedback 90 ms, content changes 160 ms and spatial movement 260 ms. Keep hit targets, keyboard focus and text in place when a selection moves. Use `ViewSwitch` for exclusive options and segmented tabs for panels.
- Capture row positions only before a user reorders a list. Cap displacement at 8 px and keep clipped rows still. A second action interrupts the first. Skip motion when the system requests reduced motion.

## Verification

Run `pnpm brand:swatch` to build the offline guide, PNG and PDF. Switch appearances, try the controls and advance the sample session. Run `pnpm check`, `pnpm test` and `pnpm package:mac` on macOS. Run the packaged checks in `apps/desktop/test` with Node, including `redesigned-workspace.ts`, `packaged-controls.ts`, `browser-toolbar.ts` and `review-content.ts`. Use Playwright’s `colorScheme: null` to let Electron supply the actual appearance.

## References

[Untitled UI tables](https://www.untitledui.com/react/components/tables) informed the grouped toolbar and row actions. [Kumo buttons](https://kumo-ui.com/components/button/) informed sizing and control variants. Orbit implements these patterns in its own shared library.
