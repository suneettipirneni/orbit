# Orbit

Orbit is a local-first Electron app for Anki collections. The workspace, editor and reviewer run in React. Electron hosts the native menus and a private TypeScript loopback API. A supervised Node utility process owns the live collection and calls Anki’s Rust engine through Node-API. Keeping the owner in its own process lets the API read committed SQLite snapshots while Anki schedules reviews.

## Use Orbit without sync

A fresh installation opens a local collection. Create decks, edit cards and study without
an account or sync server. Grades, schedules, media and review history stay on that device.
Keep a separate backup. Syncing between devices is [optional](apps/sync/README.md). A self-hosted relay can also require
[Better Auth sign-in and per-device approval](apps/sync/accounts/README.md).
On desktop, open **Settings → Account** for optional passkey sign-in and Orbit Sync controls.

On Mac, use **File → Switch Profile… → Manage profiles… → New profile** for an empty local
collection alongside an existing linked one. The browser workspace uses Orbit's local
collection process to read and write files. It works without the Rust sync server.

## Orbit on iPhone and iPad

The [Expo and React Native app](apps/mobile/README.md) uses the same Anki engine with a separate on-device collection. Transfer decks as `.apkg` files.

## Open Orbit on macOS

[Download Orbit for Apple silicon](https://orbit-flashcards.vercel.app). Open the DMG and drag Orbit into Applications. The app is ad-hoc signed and has not been notarized by Apple. macOS may block it.

See the [download site and release workflow](apps/site/README.md) for publishing instructions.

Build with Node 24, pnpm 12, the macOS command-line tools, Rust/Cargo and Protocol Buffers (protoc). Run `pnpm install` and `pnpm package:mac`. Open `apps/desktop/dist/Orbit.app` in Finder. The bundle includes Electron, the React workspace, the Node collection runtime and a local ad-hoc signature. Orbit → About Orbit shows the local build number.

See [source build and generated assets](docs/source-build.md) for pinned build
inputs, reproduction commands and the source-only release boundary.

To import a deck from Finder, choose **Open With → Orbit** on an `.apkg` file and review the import options. Opening several packages queues their import windows. Opening a `.colpkg` or a legacy collection package asks before replacing the active profile’s collection and backs it up before proceeding.

## Run from source on macOS

Install the build prerequisites above, then run the following commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm desktop
```

Orbit opens its own profile under `~/Library/Application Support/Orbit`. Set `ORBIT_DATA_DIR` to choose a different Orbit profile directory. Import a deck through **Import**. The Electron reviewer plays supported audio and video inside the card renderer.

**Edit menu** names the last collection change you can undo and the next change you can redo. On Mac, use **⌘⌥Z** for collection undo and **⇧⌘⌥Z** for redo. On Windows and Linux, use **Ctrl+Alt+Z** and **Ctrl+Alt+Shift+Z**. Text fields keep their standard editing shortcuts.

## Time Machine

Open **Time Machine** in the sidebar. Choose a preset, select a day or two endpoints in **Calendar**, or drag across the chart to zoom into a batch of edits. Calendar days start at local midnight. **Today** follows your Anki study day. The two handles also support arrow keys for seconds and Shift + arrow keys for minutes.

**Net changes** compares the first and last recorded value of each property in the period. **All events** includes repeated actions, undo and redo. Filter by change type or search the current title, deck, origin and recorded values. Expand a row to inspect both values and follow each recorded step in chronological order. **Whole card** includes other properties and reversals within the selected time and study set, even if they fall outside the search. **Browse**, **Add to study set** and **Share** use the distinct available cards across matching pages. Sharing proposes unsuspension and leaves the rest of the history private.

Use the Card browser’s search chips or **Filters** to combine current card criteria with recorded changes. For example, `tag:lecture change:Fields source:Editor steps:>1` finds repeated field edits on cards currently tagged lecture. `before:*calculated* after:*measured*` checks the two recorded values. Use `property:Front` for a particular field. The source of a net change is the last recorded action. Time Machine keeps recent searches only while the screen is open.

Open a saved set’s history from **Study sets** or choose a set at the top of **Time Machine**. The comparison includes the history of its current cards, even before they joined, plus changes to the set itself, including removals. **Add to study set** creates a set or adds the matches to an existing set, skipping duplicates.

Desktop tracks local card additions and deletions, suspension, burial, flags, moves, scheduling, review and lapse counts, tags, note type conversions, field edits, deck names and study set membership. Note edits are shown for each affected card. External edits, sync, imports of decks or collections, media, templates and settings are outside this history. The timeline supports comparison and selection. It cannot restore deleted content.

History stays in the local profile for up to 30 days. It can contain field excerpts, tag names and titles of deleted cards. Clear it from **Time Machine → About Time Machine → Clear history**. Existing manual unsuspensions migrate on first use. Earlier actions that were never recorded cannot be reconstructed.

## Study sets and sharing

Open **Study sets** in the sidebar to find a saved set, open a shared file, or start a **New set**. In **Card browser**, check cards and choose **Add to set**. Name a new set or add to an existing one. Select a set beside Saved searches to browse, filter, study or share its cards. A card can belong to multiple sets without changing decks. In Notes view the selection includes all sibling cards. Use Cards view to pick an individual cloze.

After a lecture, open **Study sets → Unsuspended today**. Choose **Time range** to narrow the results to one class or a batch. Orbit records manual unsuspensions made in this desktop profile for 30 days, starting when this version is installed. The view excludes currently suspended cards. Use **Clear history** in the view’s menu to remove the activity log.

- **Share** on checked cards or **Share all** on a set saves a Share Tools v1 `.ankipatch` suggesting that the recipient unsuspend those cards. To share exact suspension states, choose **More → Export selection → Current suspension states** in Cards view.
- **Import** or **Open With → Orbit** opens a review grid. Check the proposed changes, then apply them in one undoable action. Suggested suspensions start unchecked. **Save set** keeps all references without changing the schedule. **Keep set when applying** also retains the set if the changes are undone.
- Both people need matching cards. Orbit matches note GUIDs and card ordinals, skips ambiguous or unavailable matches, and can resolve missing references in a saved set after a later deck import. Patch files contain identifiers and target states. They do not contain study history, card text or media. Orbit also accepts `.antipatch` as an alternate extension for the same format. The file limit is 10 MB and 50,000 cards.

With [Orbit sync](apps/sync/README.md), saved sets follow your paired collection across Mac, iOS and the web. You can edit them offline. Open **Study sets → Recently deleted** to restore a paired set for 30 days. Removing a set leaves its cards and review history intact.

Unpaired sets, Time Machine and **Unsuspended today** stay local to each profile. Anki sync and portable collection exports exclude study sets. Export sets separately to share or transfer them.

## Library and study

**Deck library** lists the scheduler's available new, learning and review counts for each deck. Select a deck to inspect it. The Electron Workspace menu contains New Deck, Add Note, Card Browser, Saved Searches and Study Selected Deck. The sidebar also opens the card browser, statistics, preferences, import, export and sync. **Settings** brings the sidebar layout, sync settings and backup retention into the workspace. **Study preferences** sets the next-day boundary and learn ahead limit. Choose **Organize deck** in the detail panel or **Workspace → Organize Selected Deck…** to rename or move a deck with its subdecks. The preview shows the new path and card counts before saving. Use **Undo** in the library to restore the previous location. Pin a deck from its detail panel to keep it in the sidebar. The sidebar rail preference is saved per profile.

**Delete deck** in the inspector or **Workspace → Delete Selected Deck…** previews the entire branch. It counts cards and notes to delete, lists included subdecks, and shows how many cards will return to their home decks. Anki recreates its Default deck if it belongs to the deleted branch. Use **Undo** in the library to restore the branch.

**Deck options** in the inspector or Workspace menu opens the selected deck’s scheduling preset. Set learning steps, review intervals, leech handling, card order and sibling burying. Edit the shared preset, assign an existing one, or choose **Copy preset** to try changes on one deck.

With the classic scheduler, **Deck options → Reviews → SM-2 multipliers** sets starting ease, the interval modifier, and the Hard, Easy and Again multipliers for the selected preset. Enter factors such as 1.25 for a 25% increase.

Under **Deck options → FSRS**, enable adaptive scheduling across the collection. Set the preset’s desired retention or enter a target for this deck. Clear the deck override to inherit the preset. Changes apply to subsequent reviews and leave existing due dates in place. **Optimize** fits parameters to the preset’s review history. Choose **Evaluate** to compare the saved and draft parameters on the same reviews. Lower log loss and lower RMSE (bins) indicate a closer fit. **Save changes** applies the draft.

**Daily limits** in the deck inspector or Workspace menu lets you edit new-card and review limits for the shared preset, this deck, or today. When you edit the preset, the footer shows how many decks use it. Clear an override to inherit the value above it. The library updates its available counts after saving. Use the desktop Edit menu to undo the change. [Anki’s daily limit settings](https://docs.ankiweb.net/manual/deck-options#per-deck-daily-limits)

**Study deck** opens an independent Electron window. Space reveals an answer. Keys 1–4 record a rating with the collection’s Anki scheduler. Press **I** for current card info or **Ctrl+Alt+I** for previous card info. Each opens its own Electron window and follows the review queue. Both actions are also in the Workspace menu. Press **E**, click **Edit note**, or choose **Workspace → Edit Current Review Note…** to open the current card in Orbit’s note editor. Saving or closing returns to the current card when the same review is still active. Choose **End session** in the reviewer or **Workspace → End Study Session** in Orbit’s menu to leave the current card ungraded. The session summary opens in an Electron window at the reviewer’s position. Choosing Study deck again during review brings the same card and side to the front. Ending early or finishing the queue shows elapsed study time, ratings, answer count and distinct cards. Choose **Browse cards** in the session summary to inspect the distinct cards you answered, or choose a rating such as **Again** to see only cards that received that rating during this session. The summary stays open while you browse. Choose **Resume study** after ending early to continue the session with its ratings and active study time. Undo last rating returns the card to review while that rating is the latest undoable collection change. Close window returns to the library.

**Statistics** is available from the sidebar, the Workspace menu and each deck’s detail panel. Set the deck and date range to compare review counts, answer times and true retention. Choose a review count in the daily table, a rating count under **Review responses**, or **View cards** on a calendar day to open the matching cards. The browser keeps the report’s deck and study-day boundaries. A card answered several times appears once. Switch the due forecast between 7, 14 and 30 days. Open **Card distributions** to see the selected decks’ current card states, intervals, ease and FSRS values. The switch in Card state controls how suspended and buried cards are counted. **Hourly reviews** shows volume and percentage correct by local hour. Its period starts at the report’s date range and can extend to all recorded history. Choose **Table** for exact hourly counts.

**Change note type** is available for checked rows in the card browser and the Workspace menu. Choose a destination type, map its fields, and choose which existing card supplies each destination card’s schedule. The panel includes sibling cards and shows any fields or standard cards the mapping will discard. Anki handles cloze card generation. Changing a note type requires a one-way sync. [Anki browser actions](https://docs.ankiweb.net/manual/browsing#notes)

**Card browser** searches questions and note fields using Anki search syntax. The **Browse collection** tree in the workspace sidebar groups saved searches, Today, card states, flags, decks, note types and tags. Expand a note type to browse its card templates or populated fields. Choose an item to run its search. Hold ⌘ (Ctrl outside macOS) to intersect with the current search, Shift to add alternatives, Option/Alt to negate, or ⌘⇧/Ctrl+Shift to replace terms of the same kind. In the Go menu, **Focus Browser Sidebar** reveals it from the rail or compact layout. Combine a term such as `deck:Astronomy` with a status filter, then select a card to inspect its fields and tags. Use Columns to choose scheduling and note metadata or unpin the question. Select a column header to sort the full search before pagination. In Cards or Notes, use the **Go** menu or the result arrows to inspect the first, previous, next or last match across pages. In the grid or inspector, **Option+↑/↓** on Mac (**Alt+↑/↓** elsewhere) steps through results. Hold Shift with the same shortcut to jump to either end. Use ⌘F to select the current search text, ⌘⇧L to return to the result list, or ⌘⇧E to edit the current note. Use Ctrl in place of ⌘ outside macOS. From a compact inspector, focusing search or results closes the drawer and places the cursor at the requested destination. Arrow keys move between cells. Start a drag sideways or hold Shift with the arrow keys to select cells and copy their tab-separated values. Space checks a row, and Shift-clicking checkboxes selects consecutive cards on the page. Deck and tag filters suggest names from the entire collection. Choose a parent tag to include its descendants, or type a value directly. Filters builds nested all/any groups inside the current search. Choose **Answer history** to find any rating or a specific answer in the last several study days, exclude such answers, or search one exact day. Zero days ago means today. **First studied** and **Note edited** also accept a study-day window. Saved searches stores named expressions in the collection for use in Orbit or Anki. Check cards across result pages and use Move deck to choose a destination. The header checkbox selects the current page. When more pages match, choose **Select all** beside the checked count to include them. With focus in the results, ⌘A on macOS or Ctrl+A on Windows and Linux selects every match directly. Click a question or press Enter on a grid cell to inspect a card while keeping checked rows selected. The search field shows an Enter hint for an unapplied query. Escape restores the previous query, and Clear search removes it. Choose **Tags** in Cards or Notes view, or **Workspace → Edit Selected Tags…**, to edit tags across the checked pages. The panel shows how many notes and cards are affected, counts notes with each tag, and identifies subtags included in a removal. **Undo** restores the previous tags while the edit is the latest collection change. Open **More** to suspend, bury or flag the checked cards. The flag menu uses the collection’s custom labels. A new query, state filter or browser mode clears the selection. Switch to Notes to browse each source note once, inspect its fields and generated cards, or open its siblings with Show cards. Edit note opens Orbit’s field editor. Add note opens the same editor with deck and note-type selectors. Its shared toolbar formats text, inserts links, lists and inline math, attaches images, audio and video, records microphone audio, and numbers cloze deletions. Select a media filename in a field to play it. Fields & templates shows the selected note type’s field order and card template sources. Fields with custom HTML open in source mode. Expand a field to work on a long answer or attachment. Escape restores the other fields. Card info shows the selected card’s review log, scheduling and available FSRS estimates. Its navigation follows the current search across pages. Preview opens a separate window on the selected card. Use Previous and Next or the left and right arrow keys to move through the complete search in grid order. To preview a subset, check the cards and choose Preview in the selection toolbar. To inspect siblings, use Show cards on a note, then Preview. Each card opens on its front. Preview leaves scheduling and review history intact.

**Select rows and act on them.** In Cards or Notes, drag up or down from a row to check a range. Start on a checked row to clear it. Reverse direction to adjust the range, or press Escape during the drag to cancel. Right-click a checked row to see actions and shortcuts. Use ⌘1–7 to toggle flags, ⌘J to toggle suspension, ⌘⇧J to toggle burial, ⌘K to mark or unmark notes, and ⌘D to move cards. On desktop, ⌘⇧P previews the selection and ⌘⇧I opens Card Info for one row. Use Ctrl in place of ⌘ outside macOS.

**Marked notes** appear with an amber star in the card browser. Use the star in the inspector for one note, or check rows and use **Mark** or **Unmark** in the selection toolbar. A mixed selection marks the remaining notes. **Workspace → Toggle Note Mark** follows the checked selection or the inspected note. The **Marked** view combines with the current search. Sibling cards share the note’s mark, and Undo restores the previous marks.

**Create copy** opens an independent draft from the inspected card or note. It carries over the note type, formatted fields, media references, and tags. A card supplies its home deck, including when it is in a filtered deck. In Notes view, the first card template supplies the starting deck. You can change the destination before saving. **Add copy** generates new cards with their own schedules.

For a series of notes, select **Keep adding** in the editor footer. Pin a field beside its name to carry its content into the next note of that type. Field pins persist in the note type’s **Remember last input** setting. **Add note** or **⌘ Enter** (**Ctrl Enter** on Windows and Linux) saves the current note. The next draft keeps its deck, note type and tags, and focus moves to the first visible unpinned field. **Close** finishes the session.

When you add or edit a note, a matching first field produces a **matching note** disclosure. Expand it to compare existing fields, decks and tags with your draft. Use the arrows to inspect additional matches. You can still add the note when the duplicate is intentional. This uses Anki’s first-field search across decks within the current note type. [Anki duplicate check](https://docs.ankiweb.net/manual/editing#duplicate-check)

Check rows and choose **Scheduling** to change cards across pages. Set a due date or range, reposition new cards, reset cards to new, or record a grade for each selected card. The panel shows the mix of learning states before you apply the change. Use **Undo** in the result bar to restore the previous schedule.

Choose **Find and replace** in the browser or **Workspace → Find and Replace…** in the desktop menu. Select checked cards’ notes, checked notes, or the entire collection. Pick a field, all fields, or tags. Match case and regular expressions are optional. The panel shows the scope and proposed substitution. **Undo** restores the previous content.

In **Cards** or **Notes**, check rows and choose **Delete notes**. The confirmation lists note titles, the total cards to remove and any sibling cards outside the selection. **Undo** restores the notes and their cards. On desktop, **Workspace → Delete Selected Notes…** opens the same confirmation.

Open **Note types** in the sidebar or **Workspace → Note Types and Templates** in the desktop menu to browse the active collection. Switch between note types and card templates, search their names, and select a result to inspect its fields and front/back example. **New note type → Start from** offers Anki’s six built-in types and copies of types in your collection. Choose a built-in to recreate a missing type or start with its original fields and templates. **Add note** starts a draft using the selected type. **Note type actions → LaTeX settings** sets the document header, footer and output format for newly generated classic LaTeX images. **Delete note type** in the same menu shows how many notes and cards will be removed. **Undo** in the library restores them together.

Choose **Workspace → Manage Fields…** or the field settings button in the deck library to edit a note type. Add, rename and reorder fields, select the sort field, or set editor preferences per field. Removing a field asks for confirmation with the number of affected notes. Anki migrates saved notes and updates their template references.

From the note editor, choose **Fields & templates → Edit templates…** to edit an existing card type’s front, back or shared CSS. The preview renders the open note draft with Anki’s engine and collection media. Switch card types, preview individual cloze deletions or change device width before saving. Choose **Manage card types** beside the card type selector to copy, rename, move or remove a standard template. **Apply to draft** returns to the preview. Give a copied card type a distinct front before saving. **Save templates** shows how many existing cards a removal affects before applying it. Cloze note types generate their cards from deletion numbers. Saving templates leaves the open note draft intact.

Select a regular deck and choose **Custom study** in the inspector or **Workspace → Custom Study…** on desktop. Adjust today’s new or review limit, revisit forgotten cards, review ahead, preview recent additions, or choose cards by state and tags. The result shows the affected deck and offers Undo. Choose **View session → Study deck** to open the independent reviewer.

Choose **New deck → Create a filtered deck…** to collect cards using one or two Anki searches. Each search has its own limit and order. Preview shows up to 20 eligible cards. Build, empty and rebuild use the active scheduler. Turn off **Reschedule after review** for a practice session. On desktop the builder is also available under **Workspace → New Filtered Deck…**.

The desktop **Backups** screen lists the active profile’s collection packages. Select an archive to compare deck, note, card and review counts with the current collection. **Create backup** uses Anki’s profile backup engine. **Retention** opens Orbit’s backup settings. Set the minimum interval in minutes and the number of daily, weekly and monthly backups to keep for the active profile. **Restore…** asks for confirmation before replacing the collection. Profile backups omit media, and the inspector reports the actual media file count for each archive. Use Orbit’s collection package export with media for a media-inclusive copy. **Open folder** opens the active profile’s backup directory in the system file manager.

Open **Workspace → Collection Tools…** to check the active profile. **Run checks** scans for missing and unused media, empty cards and duplicate notes in the selected field. Browse affected notes directly from a result. Selected unused files go to Anki’s media trash and can be restored. **Manage all empty cards…** shows how many cards and notes will be deleted. Orbit keeps one card on otherwise empty notes by default. **Undo cleanup** restores a deletion. **Check and repair…** runs separately and creates a profile backup before checking the database.

Open **Workspace → Sync…** to see the active account, server, last collection sync and local counts. **Check status** asks Anki whether changes or a full sync are pending. **Sign in to sync** connects this profile to AnkiWeb or its configured server in an Orbit dialog. After sign-in, Orbit starts a sync. **Sync now** synchronizes a connected profile. Longer transfers show progress in Orbit. Choose **Stop sync** to interrupt the transfer. If the server is unreachable, **Retry sync** reconnects using that profile. Open **Error details** to inspect the original failure. If the server rejects the saved credentials, Orbit prompts you to sign in again. When a full sync is required, Orbit shows which copies can be kept. Downloading backs up the local collection before replacement. Cancelling keeps both copies. **Configure** opens Orbit’s profile sync settings for automatic sync, media intervals, network timeout, a custom server, and requesting a full sync. Changing servers signs the profile out. **Media log** opens an Orbit dialog with recent transfer messages for this profile session. Closing it keeps a transfer running. Choose **Stop media sync** to interrupt the active transfer. When quitting during media sync, Orbit waits for attachments to finish. **Stop sync and quit** leaves pending attachments for the next sync. Anki’s [self-hosted server guide](https://docs.ankiweb.net/manual/sync-server) covers custom endpoints.

Choose **Export** in the sidebar or **Workspace → Export…** to save a deck package, a whole collection, notes as tab-separated text, or rendered questions and answers. Deck scope includes subdecks. Package options control scheduling, media and older-client support. Text exports can include fields such as note identifiers and tags. **Save as…** uses the system file picker. Electron uses Node writers for all four formats. To export checked rows across browser pages, use **Export selection** or **Workspace → Export Selection…**. Deck packages include the selected notes and their sibling cards. Cards as text exports exactly the checked cards in Cards view, or all sibling cards in Notes view. The **File → Export** menu opens the same Orbit dialog. See the [Anki export format reference](https://docs.ankiweb.net/manual/exporting) for package contents and compatibility.

Choose **Import** in the sidebar or **Workspace → Import…** to select a file. For CSV, TSV and TXT files, Orbit snapshots the file and detects its separator, deck, note type and sample rows in TypeScript. Import uses the snapshot you reviewed even if the original file is edited afterward. Map source columns to note fields, choose how to handle existing notes, and switch between raw and mapped previews before importing. The results group added, updated and skipped notes, with paginated field values for inspection. File headers can supply deck names, note types, tags and note identifiers per row. See [Anki’s text file format](https://docs.ankiweb.net/manual/importing/text-files).

Deck packages opened from Finder or Import show note, card, graded-review and media counts from the copy that will be imported. For Mnemosyne databases, the dialog shows the destination deck and note count. Choose whether to include scheduling and deck presets, merge note types, and update existing notes. Review the grouped results before closing. Importing a collection package asks for confirmation before replacing the active collection.

In **Add note → Image Occlusion**, choose an image and drag to draw rectangles or ellipses. Use **Next mask** to group shapes on one card. Edit or copy the note from the card browser. Imported polygon, text and rotated masks are preserved and accessible through **Mask source** and card preview.

### Collection media

Open **Collection media** from the sidebar or Workspace menu to search the active profile’s files. Grid and list views share type filters, sorting and pagination. Node reads the media inventory and builds previews locally, including oriented image thumbnails, SVGs, PCM WAV waveforms and plain-text excerpts. Raster previews fit within 600 × 400 pixels. Files over 64 megapixels or 256 MiB show a file icon. Choose **Add file…** to add an attachment. If the filename is already in use, Orbit reuses matching content or gives the new file a checksum suffix. Select a file to preview it, inspect its note and template references, or open matching notes. **Replace file…** opens the system picker. Node replaces the contents under the original filename so existing notes keep their references. The replacement needs the same extension. If the attachment changes while the picker is open, refresh the library before trying again. **Check media** opens Anki’s missing and unused file results in Collection tools.

The library overview shows the next seven days of scheduled reviews or the past seven days of answers. Select a deck from the workload breakdown to inspect its queue. In the editor, **Preview** shows the unsaved note using its card template. Large windows start with the preview open. The workspace bundles variable Inter for offline use. The authoring surface uses 13px Inter for writing and 12px monospace for source. Card previews and reviews use the note type’s template styling.

In a Cloze note, select the words to hide and choose **Insert cloze** or press **⌘⇧C** (**Ctrl+Shift+C** on Windows and Linux). Choose **Same card** to group another answer with the most recent cloze number. Holding **Option** or **Alt** while inserting a cloze does the same. With an empty selection, start typing the answer at the caret. Include `::hint` after the answer to show a hint during review.

On supported Apple silicon Macs, select a passage in a cloze field and choose **Suggest cloze** in the formatting toolbar. Review or edit the highlighted answer, then choose **Insert into text**. The helper sends only the selection to Apple’s on-device model. Saving the note creates ordinary Anki cards. The optional helper uses macOS 26 or later and requires the Foundation Models SDK when building. [Apple’s system language model](https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel)

To send new reverse cards to a separate deck, open **Note types → Edit template → Manage**, select the reverse card type, and choose **Deck for new cards**. Apply the draft and save the templates.

In **Note types → Edit template → Browser appearance**, customize the grid question, answer, font family and size for the selected card type. **Apply to draft** stages those settings. **Save templates** writes them to the collection. **Reset** restores the browser defaults for that card type.

Open a field’s **Source** control or **Fields & templates → Edit templates** to edit highlighted HTML and CSS. Type `{{` in a template to complete a field from that note type. A completed expression appears as an inline token. Double-click it to edit the expression, or press Backspace immediately after it. Arrow keys select a completion, Enter or Tab accepts it, and Escape closes the list.

## Workspace

Orbit Sync is experimental. Try [two disposable replicas and a self-hosted Rust server](apps/sync/README.md) or start with the [framework-independent TypeScript client and React hooks](packages/sync-client/README.md). [Check milestone progress](docs/sync-progress.md) or run `pnpm sync:progress` for the verified percentage and remaining work. The [milestone plan](docs/sync-engine.md) covers performance targets and the longer-term migration from AnkiWeb.

Vite builds the React workspace with React Compiler and the Tailwind CSS v4 Vite plugin. Orbit's colors, type sizes, spacing and radii live in the [Tailwind theme](apps/web/src/styles.css). The stylesheet scans both the web app and the shared UI package. At 1200 CSS pixels and above, deck and browser details dock from the top to the bottom of the workspace. Search, filters, and list actions stay in the results column. The header and action footer stay visible while details scroll independently. Smaller windows open those same details in a drawer.

### Apps and packages

For a desktop command, follow the request from the web UI through the local API to the collection owner. Mobile sends study commands through its native bridge. Both paths use the Rust Anki core.

| App                               | Start here for                                            |
| --------------------------------- | --------------------------------------------------------- |
| [Desktop](apps/desktop/README.md) | Electron windows, profiles, menus and native file dialogs |
| [Web](apps/web/README.md)         | React workspace, card browser, editor and reviewer        |
| [API](apps/api/README.md)         | Local HTTP server, command validation and snapshot reads  |
| [Mobile](apps/mobile/README.md)   | iPhone, iPad, widgets and Apple Watch                     |
| [Site](apps/site/README.md)       | Public download pages and release metadata                |
| [Sync](apps/sync/README.md)       | Self-hosted relay, account setup and recovery tools       |

| Package                                       | Start here for                                           |
| --------------------------------------------- | -------------------------------------------------------- |
| [contracts](packages/contracts/README.md)     | Command inputs, results and shared validation            |
| [collection](packages/collection/README.md)   | Live collection process, queries and transfers           |
| [anki.js](packages/anki.js/README.md)         | Anki engine bindings, rendering, cards and transfers     |
| [anki-core](packages/anki-core/README.md)     | Rust backend, Node addon, iOS library and UniCase        |
| [react-hooks](packages/react-hooks/README.md) | Suspense reads and React Actions across web and mobile   |
| [ui](packages/ui/README.md)                   | Web controls, theme and interaction styles               |
| [study-sync](packages/study-sync/README.md)   | Study clients, change subscriptions and review handoff   |
| [sync-client](packages/sync-client/README.md) | Replication, local queries, mutations and React bindings |
| [sync-engine](packages/sync-engine/README.md) | Rust operation log, encrypted objects and snapshots      |

`pnpm dev` starts a standalone browser workspace with a separate local collection in `.orbit-data/web`. Open the private URL printed by the process. This mode supports creating decks, searching cards, and adding and editing notes. The desktop runtime provides the review, file-transfer and profile-management windows.

### Source organization

See the [design notes](design/) for visual direction. The web renderer keeps the shell, deck library and card browser in separate folders under `apps/web/src/components`. Each feature owns its views, state transitions and feature styles. The shared UI package publishes direct component entry points such as `@orbit/ui/detail-drawer`. This follows the feature grouping in [Vercel Commerce](https://github.com/vercel/commerce/tree/main/components/cart) and the shared UI exports in [Vercel’s Turborepo example](https://github.com/vercel/turborepo/blob/main/examples/basic/packages/ui/package.json).

Use a reducer when a component needs more than three local state values. Keep effects that synchronize with external systems in purpose-named hooks. Let React Compiler handle memoization. The desktop host owns window lifecycles, and its RPC adapter delegates collection operations to `packages/collection`.

### Responsive controls

Web and iOS both use React Compiler. Keep shared hooks in `@orbit/react-hooks` free of DOM and native imports. The web and native button primitives accept `action(signal)`. Return the request promise so the button can guard against duplicate activation until it settles. A synchronous click handler can still cancel the web action with `preventDefault()`.

Controlled inputs accept `changeAction(next, signal)`. Pass the signal through to cancellable work, check it after non-cancellable calls and update the confirmed value only on success. Handle expected errors in the owner so React can roll the optimistic value back. Each control cancels its own superseded choices. Independent writes such as grading need the scheduler's existing turn checks as well.

Keep a stable read promise above the Suspense boundary. Define its skeleton fallback in the same file as the component it represents, and give it an accessible status label. Keep search fields outside the boundary so they remain available while results arrive.

## Owner auto-merge

Apply the `auto-merge` label to opt in to a squash merge after the required checks pass. Remove the label to cancel. The workflow accepts only open, non-draft PRs authored by [@suneettipirneni](https://github.com/suneettipirneni) from this repository into `main`. Other contributors use manual merges.

Keep GitHub's repository-wide auto-merge setting off. The workflow checks the author's numeric GitHub ID and the current head commit before merging. GitHub enforces the required checks independently through the **Orbit required CI** ruleset. Merges use the built-in Actions token, so push workflows may need a manual run. TestFlight always requires a manual dispatch.

## Verification

After `pnpm build`, run `node apps/desktop/test/responsiveness.ts` to exercise a temporary collection with 500 decks and 100,000 cards. It checks bounded rendering, keyboard navigation, loading reveals, scroll restoration, cancellation, rollback and duplicate activation. Timings are local measurements and vary with machine load.

```sh
pnpm check
pnpm build
pnpm test
pnpm test:desktop
pnpm test:mac
```

`pnpm check` runs oxfmt, Oxlint and TypeScript. The signed-app regression launches a disposable profile, opens the Electron reviewer, edits and grades a card, checks its persisted rating, inspects the process tree and verifies shutdown. The diagnostic suite also compares results against upstream Anki. Developers running those optional comparisons and fixture-based tests can install uv and run `pnpm setup:compatibility`.

### CI and caching

[Orbit CI and Mac releases](.github/workflows/mac.yml) runs on PRs, pushes to
`main` and `next`, and stable version tags. Format, lint, type checking, Rust
tests, the Expo compiler probe, deck artwork and tooling tests run as independent
Linux jobs. The compiler and artwork checks bundle workspace source directly.
Turbo tracks transitive source changes through `^sources` without building native code.

The Apple silicon build runs in parallel with those checks. Workspace tests
reuse the native Anki addon, SQLite extension and relay. Desktop tests also
need the AppKit sidebar and web bundle. Each suite has its own job.
Changes to packaging and updates also exercise the installer and upgrade with
a disposable key. See [stable releases](apps/site/README.md#publishing-a-mac-release).

Run the same graphs locally with Node 24, the pinned pnpm, Rust 1.99 and the
[coverage prerequisites](#line-coverage). Run `node tools/anki-build/build.ts --prepare-only`
on a fresh checkout before running tests from restored build artifacts.

```sh
pnpm exec turbo run '//#format:check' '//#lint' check 'orbit-rust#lint' --continue
cargo fmt --all -- --check
pnpm exec turbo run build test '@orbit/mobile#test:compiler' '@orbit/desktop#test:covers' '//#test:tooling' --concurrency=3 --continue
```

Turbo discovers the relay, engine and SQLite crate through the root Cargo
workspace and lockfile. Cargo builds their dependency closures. The native
Anki addon retains a separate lockfile for its patched dependencies. Update
the Rust input lists in `turbo.json` when adding a crate or an external build
input. Inspect `pnpm exec turbo run build test --dry=json` to check dependencies
and hashes. Use `--force` to rerun tests against a changed local environment.

Actions restores downloads, compiled Rust dependencies and Turbo results
across runs within GitHub's cache scope. Task hashes account for source,
dependencies and toolchains. Within a run, the `mac-build` artifact carries
the current build's Turbo entries to tests, packaging and the extra `next`
integrations. Each job restores its own dependency graph. The build and test
caches retain only their own results. Packaging signs a fresh app and only
the publishing job can write a release. Private keys are never cached.

### Line coverage

The [full report](.github/workflows/coverage.yml) runs weekly and on demand.
The job summary includes per-workspace and combined line counts. Download
the coverage artifact for details. Aim for 90% as a guideline. Coverage
percentages do not gate a PR or release.

Run `pnpm coverage` on a Mac with the normal build dependencies, `pnpm setup:compatibility`, Chrome, Playwright Chromium (`pnpm --filter @orbit/site exec playwright-core install chromium`) and `rustup component add llvm-tools-preview`. The full run opens disposable Electron and browser profiles. Avoid packaging during the run because it temporarily builds hidden source maps.

- `pnpm coverage:js` runs Node, sync browser and desktop scenarios. Read the per-workspace counts in `coverage/report/lines.json`. Use `coverage/report/index.html` for individual ranges. A shared module may appear under both Node and a browser bundle in the HTML. The line totals count each source line once and require full coverage in at least one runtime.
- `pnpm coverage:rust` runs the sync crates, relay integration tests and Node suites against an instrumented native Anki addon. See `coverage/rust/lines.txt` and `coverage/native/lines.txt`.
- The full command combines the counts in `coverage/summary.json`. This measures application and package JS/TS, including unimported modules, and LLVM lines from the tested Rust targets. Swift, platform-only Rust, build tools, test harnesses, benchmarks and third-party code remain outside the totals. Mobile screen tests mount React against the native collection addon. They substitute host controls, navigation, and platform services, so coverage does not verify iOS layout or gestures. Run `pnpm --filter @orbit/mobile test` after building the addon to repeat them.

## Runtime and design status

Orbit pins Anki’s Rust core in `tools/anki-build/build.ts`. The aqt archive supplies browser assets such as MathJax at build time. Python and Qt are not part of the app runtime; historical comparison tools live under test directories. Desktop custom JavaScript scheduling runs inside the isolated card frame, with native validation before grading; Node SDK callers use the bounded QuickJS runner, and the image-occlusion editor supports polygon, text and rotated masks. See the current [feature inventory](docs/feature-parity.md), [browser parity audit](docs/browser-parity.md), and [custom scheduling compatibility notes](docs/custom-scheduling.md) for implementation evidence and remaining limits. V1 covers the local desktop app; add-ons, AnkiWeb integration and mobile apps are deferred to V2. The [visual release review](docs/visual-release-review.md) records the latest inspected surfaces and corrections; generated screenshot galleries remain local artifacts. See the [Foundation Models research memo](docs/research/apple-foundation-models.md) for local assistance on Apple silicon.

The [UI Harmony audit](design/UI-AUDIT.md) documents visual inconsistencies and corrections. See the [design system](design/design-system.md) for the visual foundations and component guidelines.

Anki's collection and desktop distributions identify their license as AGPL-3.0-or-later. See the [upstream project](https://github.com/ankitects/anki) and each installed distribution's license for distribution requirements.

The shared UI in `packages/ui` includes the full shadcn Base Nova component set. Import stock primitives from `@orbit/ui/components/ui/<name>`. The `@orbit/ui/button` entry also re-exports the stock Button. The renderer loads `@orbit/ui/theme.css` for brand tokens, shadcn’s base border and focus colors, and animation utilities.
