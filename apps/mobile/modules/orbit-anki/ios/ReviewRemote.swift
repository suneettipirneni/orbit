import Foundation

// Remote mode carries only a presentation ID and the currently valid
// buttons. One packet fits even the default Bluetooth LE payload (20 bytes).
struct RemoteFrame: Codable, Equatable, Sendable {
    enum Action: UInt8, Codable, Sendable {
        case idle, question, answer, reveal, again, hard, good, easy

        var rating: WatchRating? {
            switch self {
            case .again: .again
            case .hard: .hard
            case .good: .good
            case .easy: .easy
            default: nil
            }
        }

        init(_ rating: WatchRating) {
            switch rating {
            case .again: self = .again
            case .hard: self = .hard
            case .good: self = .good
            case .easy: self = .easy
            }
        }
    }

    static let service = "7276A474-272B-4E86-9F63-FD875FD39689"
    static let characteristic = "E7456E0A-9D56-44CE-B984-81C5C4E613C5"

    let id: UUID
    let action: Action

    init(id: UUID, action: Action) {
        self.id = id
        self.action = action
    }

    func accepts(_ press: Self) -> Bool {
        guard id == press.id else { return false }
        return (action == .question && press.action == .reveal) ||
            (action == .answer && press.action.rating != nil)
    }

    var data: Data {
        withUnsafeBytes(of: id.uuid) { Data($0) } + Data([action.rawValue])
    }

    init?(data: Data) {
        guard data.count == 17, let byte = data.last, let action = Action(rawValue: byte) else { return nil }
        self.init(id: UUID(uuid: data.withUnsafeBytes { $0.loadUnaligned(as: uuid_t.self) }), action: action)
    }
}
