// Swift integration tests are another consumer of the same OrbitStudy
// commands as the TypeScript client. Decode only fields under test.
import Foundation
@testable import OrbitAnki

struct NoteRevision: Codable, Sendable { let identity, contents: String }
struct StaleNote: Error { let current: NoteDraft }

struct DeckNameChanged: Error, Decodable, Sendable {
    let saved: String
}

struct NoteDraft: Codable, Sendable {
    var id: String?
    var deckID: String
    var labels = ["Front", "Back"]
    var fields = ["", ""]
    var tags = ""
    var revision: NoteRevision?
}

struct CardSearch: Decodable, Sendable {
    let token: String
    let total: Int
}

struct CardPage: Decodable, Sendable {
    let rows: [CardRow]
    let total: Int?
    let consumed: Int
}

struct CardRow: Identifiable, Decodable, Sendable {
    let id, deck, title: String
    let tags: String
    let queue: Int
}

struct ReviewEntry: Decodable, Sendable {
    let timestamp, rating, milliseconds: Int
}

struct CardDetail: Decodable, Sendable {
    struct Content: Decodable { let front, back, css: String }
    let face: Content
    let draft: NoteDraft
    let noteType, template: String?
    let reviews, queue, interval, lapses: Int
    let deck: String
    let history: [ReviewEntry]
}

enum DeletionTarget: String, Codable, Sendable {
    case deck, note
}

struct DeletionPreview: Codable, Sendable {
    let revision: String
    let path: String?
    let deleted, returned: Int
}

struct EditTicket: Sendable {
    let id: String
    let request: Data
    static func deck(_ id: String, name: String, deck: String, expected: String) throws -> Self {
        try Self(id: id, request: JSONSerialization.data(withJSONObject: [
            "action":"deckSaved", "name":name, "id":deck, "expected":expected, "ticket":id
        ]))
    }
    static func note(_ id: String, _ draft: NoteDraft) throws -> Self {
        try Self(id: id, request: JSONSerialization.data(withJSONObject: [
            "action":"noteSaved", "ticket":id,
            "draft": JSONSerialization.jsonObject(with: JSONEncoder().encode(draft))
        ]))
    }
}

extension Collection {
    private func readStudy<T: Decodable>(_ request: Object) throws -> T {
        try JSONDecoder().decode(T.self, from: studyData(request))
    }
    func savedEdit(_ ticket: EditTicket) throws -> Bool {
        try readStudy(JSONSerialization.jsonObject(with: ticket.request) as! Object)
    }
    @discardableResult
    func saveDeck(_ name: String, id: String? = nil, expectedPath: String? = nil, commandID: String? = nil) throws -> String {
        var input: Object = ["action":"submitDeck","name":name]
        input["id"] = id
        input["ticket"] = commandID
        if let id {
            if let expectedPath { input["expected"] = expectedPath }
            else { input["expected"] = try call("GetDeck", ["did":id])["name"] }
        }
        let bytes = try studyData(input)
        if let changed = try? JSONDecoder().decode(DeckNameChanged.self, from: bytes) { throw changed }
        return try JSONDecoder().decode(String.self, from: bytes)
    }
    func save(_ draft: NoteDraft, commandID: String? = nil) throws {
        var input: Object = ["action":"submitNote", "draft":try JSONSerialization.jsonObject(with: JSONEncoder().encode(draft))]
        input["ticket"] = commandID
        if let current: NoteDraft = try readStudy(input) { throw StaleNote(current: current) }
    }
    func deletionPreview(_ target: DeletionTarget, id: String) throws -> DeletionPreview {
        try readStudy(["action":"deletion","target":target.rawValue,"id":id])
    }
    func confirmDeletion(_ target: DeletionTarget, id: String, revision: String) throws {
        _ = try studyData(["action":"deletion","target":target.rawValue,"id":id,"revision":revision])
    }
    func detail(_ id: String) throws -> CardDetail { try readStudy(["action":"detail","id":id]) }
    func search(_ text: String, scope: String, deckID: String?) throws -> [String] {
        try readStudy(["action":"search","text":text,"scope":scope,"deck":deckID as Any])
    }
    func filterValues(_ field: String) throws -> [String] {
        try readStudy(["action":"filter","field":field])
    }
    func openCardSearch(_ text: String, scope: String, deckID: String?) throws -> CardSearch {
        try readStudy(["action":"openSearch","text":text,"scope":scope,"deck":deckID as Any])
    }
    func endSearch(_ token: String) {
        _ = try? studyData(["action":"endSearch","token":token])
    }
    func readCardPage(_ token: String?, offset: Int, before: String?, limit: Int) throws -> CardPage {
        try readStudy(["action":"page","token":token as Any,"offset":offset,"before":before as Any,"limit":limit])
    }
}

extension Collection {
    // Fault injection and independent postconditions only.
    func rows(_ sql: StaticString, _ args: [Any]) throws -> [[Any]] {
        let data = try self.data("DBCommand", [
            "kind": "query", "sql": sql.description, "args": args, "first_row_only": false
        ])
        guard let rows = try JSONSerialization.jsonObject(with: data) as? [[Any]] else {
            throw OrbitError("Couldn’t read the collection.")
        }
        return rows
    }
}
