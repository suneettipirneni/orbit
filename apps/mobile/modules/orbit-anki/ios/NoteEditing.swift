import CryptoKit
import Foundation

// One layout hash prevents an edit from targeting a different note.
// One content hash lets TypeScript rebase stale fields outside the actor.
struct NoteRevision: Codable, Sendable {
    let identity, contents: String
    init(id: String, guid: String, type: String, labels: [String], fields: [String], tags: String) throws {
        identity = SHA256.hash(data: try JSONEncoder().encode([id, guid, type] + labels)).hex
        contents = SHA256.hash(data: try JSONEncoder().encode(fields + [tags])).hex
    }
}

struct StaleNote: Error { let current: NoteDraft }

extension Collection {
    func editableNote(_ note: Object, id: String, deckID: String) throws -> NoteDraft {
        let type: String = try note.read("notetypeId")
        let labels: [String] = try call("GetFieldNames", ["ntid": type]).read("vals")
        let fields: [String] = try note.read("fields")
        let tags: [String] = try note.read("tags")
        let text = tags.joined(separator: " ")
        let revision = try NoteRevision(id: id, guid: note.read("guid"), type: type,
                                        labels: labels, fields: fields, tags: text)
        return NoteDraft(id: id, deckID: deckID, labels: labels, fields: fields, tags: text, revision: revision)
    }

    // Do not add an await between reading the live row and UpdateNotes.
    // This actor also applies incoming sync pages. Yielding in between
    // would let another edit slip past the comparison we just made.
    func save(_ draft: NoteDraft, commandID: String? = nil) throws {
        let ticket = try commandID.map { try EditTicket.note($0, draft) }
        if let ticket, try savedEdit(ticket) { return }
        var note: Object
        if let id = draft.id {
            note = try call("GetNote", ["nid": id])
            let current = try editableNote(note, id: id, deckID: draft.deckID)
            guard let base = draft.revision, let latest = current.revision,
                  base.identity == latest.identity, draft.labels == current.labels,
                  draft.fields.count == current.fields.count else {
                throw OrbitError("The note or its fields changed. Copy your edits before reopening the note.")
            }
            guard base.contents == latest.contents else { throw StaleNote(current: current) }
            if draft.fields == current.fields && draft.tags == current.tags { return }
            note["fields"] = draft.fields
        } else {
            guard draft.revision == nil else { throw OrbitError("The original note is missing.") }
            // A new note has no existing fields to compare. Its destination
            // still matters. A peer may have deleted the selected deck while
            // this form was open. Never fall back to Default behind the
            // user's back or publish cards with a missing parent.
            guard let deck = try? call("GetDeck", ["did": draft.deckID]), deck["normal"] != nil else {
                throw OrbitError("This deck is no longer available. Choose another deck to save the note.")
            }
            let type: String = try call("GetNotetypeIdByName", ["val": "Basic"]).read("ntid")
            note = try call("NewNote", ["ntid": type])
            note["fields"] = draft.fields.map { $0.htmlEscaped }
        }
        guard draft.fields.allSatisfy({ !$0.contains("\0") && !$0.contains("\u{1f}") }) else {
            throw OrbitError("Remove unsupported control characters.")
        }
        note["tags"] = draft.tags.split(whereSeparator: \.isWhitespace).map(String.init)
        let state: String = try call("NoteFieldsCheck", note).read("state")
        guard ["NORMAL", "DUPLICATE"].contains(state) else {
            throw OrbitError("Check the first field and any cloze deletions.")
        }
        if draft.id == nil {
            try call("AddNote", ["note": note, "deckId": draft.deckID])
        } else {
            try commitEdit(ticket, change: .note(note))
        }
        if orbitLink != nil { Task { await transfers.wake() } }
        widgetsChanged()
    }
}
