import XCTest

// This process has no access to Orbit's database, hooks or credentials.
// Interact with the shipping UI. The Node test only controls the relay,
// installs the disposable collection and checks the on-disk result.
@MainActor
final class StudyTests: XCTestCase {
    private func signal(_ stage: String) async throws {
        let base = try XCTUnwrap(ProcessInfo.processInfo.environment["ORBIT_UI_URL"])
        let url = try XCTUnwrap(URL(string: base + "/" + stage))
        let (_, response) = try await URLSession.shared.data(from: url)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 204)
    }

    func testStudyWithStalledRelay() async throws {
        continueAfterFailure = false
        try await signal("install")
        let app = XCUIApplication(bundleIdentifier: "app.orbitflashcards.mobile")
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        func find(_ prefix: String, in elements: XCUIElementQuery? = nil) throws -> XCUIElement {
            let query = elements ?? app.descendants(matching: .any)
            let match = query.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
            if !match.waitForExistence(timeout: 12) {
                print("Missing \(prefix)\n\(app.debugDescription)")
                XCTFail("Missing \(prefix)")
            }
            return match
        }
        func tap(_ label: String) throws { try find(label).tap() }
        func rate() throws {
            try tap("Show answer")
            try tap("Easy,")
            _ = try find("1 reviewed,")
        }

        app.launch()
        _ = try find("Study Default")
        try await signal("stalled")
        try find("Browse", in: app.tabBars.buttons).tap()
        _ = try find("Closest star to Earth?")
        let decks = try find("Decks", in: app.tabBars.buttons)
        decks.tap()
        // The native tab bar can expose the cached deck list before
        // the transition finishes. Existence alone doesn't tell us the
        // play button will receive a tap. Send exactly one study action.
        XCTAssertTrue(decks.wait(for: \.isSelected, toEqual: true, timeout: 12))
        let study = try find("Study Default", in: app.buttons)
        XCTAssertTrue(study.wait(for: \.isHittable, toEqual: true, timeout: 12))
        study.tap()
        try rate()
        try tap("Undo rating")
        _ = try find("0 reviewed,")
        try rate()
        try tap("End session")
        try tap("Add or import")
        try tap("Pause sync")
        _ = try find("Resume sync")
        try find("Default, 3 cards, 2 available").press(forDuration: 0.8)
        try tap("Rename deck")
        let name = try find("Deck name", in: app.textFields)
        // The sheet animates while React Native selects the existing name.
        // Explicitly clear it so typing works with or without that selection.
        if name.buttons.firstMatch.exists {
            name.buttons.firstMatch.tap()
        } else {
            name.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: "Default".count))
        }
        name.typeText("Planets")
        XCTAssertEqual(name.value as? String, "Planets")
        // Submit via Done, the same save action as the toolbar button.
        name.typeText("\n")
        _ = try find("Planets, 3 cards, 2 available")
        app.terminate()
        try await signal("restart")
        app.launch()
        _ = try find("Planets, 3 cards, 2 available")
        _ = try find("Resume sync")
        try await signal("paused")
        try tap("Resume sync")
        try await signal("reconnect")
        // The Mac renames the deck after it sees the saved grade. The
        // open React Native library must receive it without navigation.
        _ = try find("From Mac, 3 cards, 2 available")
        app.terminate()
    }
}
