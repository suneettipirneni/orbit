import json

from aqt.qt import QAction, QKeySequence, Qt


def install_menu(window, mw, send):
    """Share Anki's existing QActions so native dialogs and add-ons keep their menus."""
    bar = window.menuBar()
    bar.setNativeMenuBar(True)
    for entry in mw.menuBar().actions():
        bar.addAction(entry)
    workspace = bar.addMenu("&Workspace")
    for title, shortcut, event in [
        ("Card Browser", "Ctrl+Shift+B", "browse"),
        ("Note Types and Templates", None, "noteTypes"),
        ("Manage Fields…", None, "fields"),
        ("Collection Media", None, "collectionMedia"),
        ("Collection Tools…", None, "collectionTools"),
        ("Import…", None, "import"),
        ("Export…", None, "export"),
        ("Backups…", None, "backups"),
        ("Sync…", None, "sync"),
        ("Saved Searches…", None, "savedSearches"),
        ("Statistics", None, "statistics"),
        ("New Filtered Deck…", None, "filteredDeck"),
        ("New Deck…", "Ctrl+Shift+N", "newDeck"),
        ("Add Note…", "Ctrl+N", "addNote"),
        ("Study Selected Deck", "Ctrl+Return", "study"),
    ]:
        action = QAction(title, window)
        if shortcut:
            action.setShortcut(QKeySequence(shortcut))
        action.setShortcutContext(Qt.ShortcutContext.WindowShortcut)
        action.triggered.connect(lambda checked=False, name=event: send(name))
        workspace.addAction(action)

        if event == "browse":
            install_context_actions(workspace, window)


def install_context_actions(menu, window):
    page = window.centralWidget().page()
    actions = {}
    for title, trigger in [
        ("Daily Limits…", "open-daily-limits"),
        ("Custom Study…", "open-custom-study"),
        ("Organize Selected Deck…", "open-organize-deck"),
        ("Delete Selected Deck…", "open-delete-deck"),
        ("Select All Search Results", "select-search-matches"),
        ("Select Notes", "browser-select-notes"),
        ("Invert Browser Selection", "browser-invert-selection"),
        ("Toggle Note Mark", "toggle-note-mark"),
        ("Create Copy of Note…", "create-note-copy"),
        ("Change Note Type…", "open-change-note-type"),
        ("Export Selection…", "export-selection"),
        ("Edit Selected Tags…", "open-batch-tags"),
        ("Schedule Selected Cards…", "open-schedule"),
        ("Find and Replace…", "open-replace"),
        ("Delete Selected Notes…", "open-delete-notes"),
    ]:
        action = menu.addAction(title)
        action.setEnabled(False)
        actions[trigger] = action
        # The toolbar command opens its confirmation against the current selection.
        identifier = json.dumps(trigger)
        action.triggered.connect(lambda checked=False, key=identifier: page.runJavaScript(
            f"{available_buttons()}.find(button => (button.dataset.workspaceCommand || button.id) === {key})?.click()"
        ))

    def update():
        def enable(available):
            for trigger, action in actions.items():
                action.setEnabled(trigger in (available or []))
        page.runJavaScript(available_buttons() + ".map(button => button.dataset.workspaceCommand || button.id)", enable)

    menu.aboutToShow.connect(update)


def available_buttons():
    return """(() => {
        const modal = Array.from(document.querySelectorAll('[role="dialog"][data-open]')).at(-1);
        return Array.from((modal || document).querySelectorAll('button[data-workspace-command]:enabled:not([aria-expanded=true])'));
    })()"""
