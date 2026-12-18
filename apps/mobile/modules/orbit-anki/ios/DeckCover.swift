import Foundation

extension Collection {
    // Anki omits this key until the first custom cover is saved. Reading
    // the config envelope distinguishes absence from a failed backend read.
    func deckCovers() throws -> Object {
        let encoded: String = try call("GetAllConfig").read("json")
        guard let data = Data(base64Encoded: encoded),
              let config = try JSONSerialization.jsonObject(with: data) as? Object else {
            throw OrbitError("Couldn’t read deck covers.")
        }
        return config["orbitDeckCovers"] as? Object ?? [:]
    }

    // Match Mac's stable deck IDs. Read and patch on the collection actor
    // so an older sheet cannot overwrite another deck's edits.
    func saveCover(_ id: String, json: String) throws {
        try call("GetDeck", ["did": id])
        var covers = try deckCovers()
        let art = try JSONDecoder().decode([String: String]?.self, from: Data(json.utf8))
        if let art { covers[id] = art } else { covers.removeValue(forKey: id) }
        let value = try JSONSerialization.data(withJSONObject: covers)
        try call("SetConfigJson", [
            "key": "orbitDeckCovers", "valueJson": value.base64EncodedString(), "undoable": true
        ])
    }
}
