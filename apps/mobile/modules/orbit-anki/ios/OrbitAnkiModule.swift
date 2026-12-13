import ExpoModulesCore
import Foundation

private func json<T: Encodable>(_ value: T) throws -> String {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .millisecondsSince1970
    return try String(decoding: encoder.encode(value), as: UTF8.self)
}

public final class OrbitAnkiModule: Module {
    private let collection = Collection()

    public func definition() -> ModuleDefinition {
        Name("OrbitAnki")
        let db = collection

        AsyncFunction("library") { () async throws -> String in
            try await json(db.library())
        }
        AsyncFunction("saveDeck") { (name: String, id: String?) async throws -> String in
            try await db.saveDeck(name, id: id)
        }
        AsyncFunction("deleteDeck") { (id: String) async throws in
            try await db.deleteDeck(id)
        }
        AsyncFunction("sampleDeck") { () async throws in
            try await db.sampleDeck()
        }
        AsyncFunction("saveNote") { (draft: String) async throws in
            try await db.save(JSONDecoder().decode(NoteDraft.self, from: Data(draft.utf8)))
        }
        AsyncFunction("deleteNote") { (id: String) async throws in
            try await db.deleteNote(id)
        }
        AsyncFunction("importDeck") { (uri: String, scheduling: Bool) async throws -> String in
            guard let file = URL(string: uri), file.isFileURL else { throw OrbitError("Choose a local deck file.") }
            return try await db.importDeck(file, keepScheduling: scheduling)
        }
        AsyncFunction("exportDeck") { (id: String) async throws -> String in
            try await db.exportDeck(id).absoluteString
        }
        AsyncFunction("decks") { () async throws -> String in
            try await json(db.decks())
        }
        AsyncFunction("browse") { (text: String, scope: String, deck: String?) async throws -> String in
            try await json(db.browse(text, scope: scope, deckID: deck))
        }
        AsyncFunction("more") { (cursor: String) async throws -> String in
            try await json(db.more(cursor))
        }
        AsyncFunction("endSearch") { (cursor: String) async in
            await db.endSearch(cursor)
        }
        AsyncFunction("detail") { (id: String) async throws -> String in
            try await json(db.detail(id))
        }
        AsyncFunction("next") { (deck: String) async throws -> String in
            try await json(db.next(deck))
        }
        AsyncFunction("grade") { (token: String, rating: String) async throws in
            guard let uuid = UUID(uuidString: token), let grade = Grade(rawValue: rating) else {
                throw OrbitError("Invalid rating.")
            }
            try await db.grade(uuid, grade)
        }
        AsyncFunction("undo") { () async throws in
            try await db.undo()
        }
    }
}
