// A turn is the particular question the user is looking at. Sync could
// change that question between showing it and tapping Good. A change to
// its template can matter even if the card row itself never changed.
// Compare the records used to build this face against what the incoming
// operation touched, so unrelated edits can leave the current turn alone.

import Foundation

// Capture the records behind the rendered face once per issued turn. An
// import that adds an unrelated template should never interrupt reading.
struct ReviewDependencies: Sendable {
    let cardID, noteID, typeID, homeDeckID, presetID: String

    func affected(by keys: [String]) -> Bool {
        keys.contains { key in
            key.hasPrefix("config:") || key == "cards:[\(cardID)]" || key == "notes:[\(noteID)]" ||
            key == "notetypes:[\(typeID)]" || key == "deck_config:[\(presetID)]" ||
            key.hasPrefix("templates:[\(typeID),") || key.hasPrefix("fields:[\(typeID),")
        }
    }
}

extension Collection {
    private func presetID(_ deckID: String) throws -> String {
        let deck = try call("GetDeck", ["did": deckID])
        let normal = deck["normal"] as? Object
        return normal?["configId"] as? String ?? "1"
    }

    func reviewDependencies(_ card: Object) throws -> ReviewDependencies? {
        guard orbitLink != nil else { return nil }
        let noteID: String = try card.read("noteId")
        guard let typeID = try rows("SELECT CAST(mid AS TEXT) FROM notes WHERE id=?", [noteID])
            .first?.first as? String else { throw OrbitError("The note has changed.") }
        let original = card["originalDeckId"] as? String ?? "0"
        let home: String = original == "0" ? try card.read("deckId") : original
        return try ReviewDependencies(cardID: card.read("id"), noteID: noteID, typeID: typeID,
                                      homeDeckID: home, presetID: presetID(home))
    }

    func invalidateReview(_ keys: [String]) {
        guard let records = issued?.dependencies else { return }
        // A different assignment matters. A deck rename or count does not.
        if records.affected(by: keys) ||
            (keys.contains("decks:[\(records.homeDeckID)]") &&
             (try? presetID(records.homeDeckID)) != records.presetID) {
            issued = nil
        }
    }
}
