import Foundation

extension Collection {
    // Read the latest map and patch just this ID on the collection actor.
    // An open sheet must not overwrite covers changed on another device.
    func saveCover(_ id: String, json: String) throws {
        _ = try call("GetDeck", ["did": id])
        var covers = try libraryItems().orbitDeckCovers
        covers[id] = try JSONDecoder().decode(DeckArt?.self, from: Data(json.utf8))
        let value = try JSONEncoder().encode(covers)
        _ = try data("SetConfigJson", ["key": "orbitDeckCovers", "valueJson": value.base64EncodedString(), "undoable": true])
    }
}
