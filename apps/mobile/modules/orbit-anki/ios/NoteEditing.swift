import CryptoKit
import Foundation

// The server sees the database version at the time a change is saved. It
// cannot tell that the editor was looking at an older copy. Close that
// gap here before Anki writes a change to the local journal.
//
//    open editor          Mac edit arrives          tap Save
//    front A / back B  -> front X / back B      -> front X / back C
//    user typed C on the back                     keep both edits
//
// Keep a fingerprint of each original value so large HTML fields only
// cross the JavaScript bridge once. This is a local comparison aid. The
// relay still decides between edits that have not reached this device.
struct NoteRevision: Codable, Sendable {
    let identity: String
    let fields: [String]
    let tags: String

    static func fingerprint(_ value: String) -> String {
        SHA256.hash(data: Data(value.utf8)).hex
    }

    init(id: String, guid: String, type: String, labels: [String], fields: [String], tags: String) throws {
        // Positions only mean the same thing while the note and its field
        // layout match. Encode the components separately so embedded
        // punctuation in labels cannot make different layouts look equal.
        let layout = try JSONEncoder().encode([id, guid, type] + labels)
        self.identity = SHA256.hash(data: layout).hex
        self.fields = fields.map(Self.fingerprint)
        self.tags = Self.fingerprint(tags)
    }
}

struct NoteComparison: Error, Encodable, Sendable {
    struct Difference: Encodable, Sendable {
        let index: Int? // Tags have no field index.
        let saved: String
    }
    let draft: NoteDraft
    let differences: [Difference]
}

extension NoteDraft {
    // This produces the next editable copy, including the latest revision.
    // If a field changed on both sides, preserve the user's text in the
    // draft and return the other value for an explicit choice. No rows are
    // written until every difference is resolved and Save is pressed again.
    func merging(into current: NoteDraft) throws -> NoteDraft {
        guard let base = revision, let latest = current.revision,
              base.identity == latest.identity, labels == current.labels,
              fields.count == base.fields.count, fields.count == current.fields.count
        else { throw OrbitError("The note or its fields changed. Copy your edits before reopening the note.") }

        var result = current
        var differences: [NoteComparison.Difference] = []
        func merge(_ mine: String, _ saved: String, _ original: String, _ now: String, index: Int?) -> String {
            if NoteRevision.fingerprint(mine) == original { return saved }
            if original != now && !mine.utf8.elementsEqual(saved.utf8) {
                differences.append(.init(index: index, saved: saved))
            }
            return mine
        }
        for i in fields.indices {
            result.fields[i] = merge(fields[i], current.fields[i], base.fields[i], latest.fields[i], index: i)
        }
        // The editor exposes tags as a single free-form input. Do not
        // silently union two strings and undo a deliberate tag removal.
        result.tags = merge(tags, current.tags, base.tags, latest.tags, index: nil)
        if !differences.isEmpty { throw NoteComparison(draft: result, differences: differences) }
        return result
    }
}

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
    func save(_ input: NoteDraft, commandID: String? = nil) throws {
        let ticket = try commandID.map { try EditTicket.note($0, input) }
        if let ticket, try savedEdit(ticket) { return }
        var note: Object
        let draft: NoteDraft
        if let id = input.id {
            note = try call("GetNote", ["nid": id])
            let current = try editableNote(note, id: id, deckID: input.deckID)
            draft = try input.merging(into: current)
            if draft.fields == current.fields && draft.tags == current.tags { return }
            note["fields"] = draft.fields
        } else {
            guard input.revision == nil else { throw OrbitError("The original note is missing.") }
            // A new note has no existing fields to compare. Its destination
            // still matters. A peer may have deleted the selected deck while
            // this form was open. Never fall back to Default behind the
            // user's back or publish cards with a missing parent.
            guard let deck = try? call("GetDeck", ["did": input.deckID]), deck["normal"] != nil else {
                throw OrbitError("This deck is no longer available. Choose another deck to save the note.")
            }
            draft = input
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
            try commitEdit(ticket, method: "UpdateNotes", input: ["notes": [note]])
        }
        if orbitLink != nil { Task { await transfers.wake() } }
        widgetsChanged()
    }
}
