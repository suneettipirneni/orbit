import Foundation
@testable import OrbitAnki

struct StudyRef: Codable, Hashable, Sendable {
    let note_guid: String
    let card_ord: Int
}

struct StudyCard: Codable, Equatable, Sendable {
    let ref: StudyRef
    let id: String
    let title: String
    let deck: String
    let suspended: Bool
}

struct StudyChange: Codable, Sendable {
    let card: StudyCard
    let suspend: Bool
}

struct StudySet: Codable, Sendable {
    var id: String? = nil
    var deletedAt: Int? = nil
    var count: Int? = nil
    var name: String
    var refs: [StudyRef]
}

struct MembershipEdit: Codable, Sendable {
    enum Operation: String, Codable { case create, add, remove, delete, replace }
    let op: Operation
    let name: String
    var id: String? = nil
    var before: [StudyRef]? = nil
    var refs: [StudyRef]? = nil
}

struct StudyShelf: Codable, Sendable {
    var sets: [StudySet] = []
    var recent: [StudyRef: Date] = [:]
}


struct HistoryEvent: Codable, Sendable {
    let ref: StudyRef
    let field: String
    let before: String
    let after: String
    let source: String
    var time: Date = .now
}

// Wire adapters only. All shelf and history behavior runs in OrbitStudy.
extension Collection {
    private func shelf<T: Decodable>(_ action: String, _ args: Object = [:]) throws -> T {
        var input = args
        input["action"] = action
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return try decoder.decode(T.self, from: studyData(input))
    }
    private func payload(_ item: some Encodable) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(item))
    }
    func studyCards(ids: [String] = [], refs: [StudyRef] = []) throws -> [StudyCard] {
        try shelf("studyCards", refs.isEmpty ? ["ids":ids] : ["refs":payload(refs)])
    }
    func studySets(includeRefs: Bool = true) throws -> [StudySet] { try shelf("studySets", ["refs":includeRefs]) }
    func studySet(_ id: String) throws -> StudySet { try shelf("studySet", ["id":id]) }
    func restoreSet(_ id: String, deletedAt: Int) throws {
        _ = try studyData(["action":"restoreSet","id":id,"deletedAt":deletedAt])
    }
    struct LocalMembership: Decodable, Sendable { let before: [StudyRef]? }
    func localMembership(_ name: String) throws -> LocalMembership? { try shelf("localMembership", ["name":name]) }
    func editMembership(_ edit: MembershipEdit) throws {
        _ = try studyData(["action":"editMembership","edit":payload(edit)])
    }
    func changeStudyCards(_ changes: [StudyChange], incoming: Bool) throws -> Int {
        try shelf("changeStudyCards", ["changes":payload(changes),"incoming":incoming])
    }
    func undoStudyChanges(_ step: Int) throws { _ = try studyData(["action":"undoStudyChanges","step":step]) }
    func history() throws -> [HistoryEvent] { try shelf("history") }
    func clearHistory() throws { _ = try studyData(["action":"clearHistory"]) }
}
