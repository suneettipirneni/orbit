import Foundation

// Run as a separate iOS simulator process. Killing the XCTest process
// would also kill the code that needs to check the collection afterward.
// Both launches use the same Collection actor as the phone reviewer.
@main
struct GradeWriter {
    static func main() async throws {
        let args = CommandLine.arguments
        let collection = Collection(folder: URL(fileURLWithPath: args[1]), requiresPairing: true)
        if args.count == 3, let token = UUID(uuidString: args[2]) {
            let data = try await collection.studyData(["action": "review", "command": [
                "op": "result", "token": token.uuidString, "grade": "good", "session": "reopened"
            ]])
            let result = try JSONDecoder().decode([Int]?.self, from: data)
            // A fresh owner cannot offer Undo for a lost session.
            guard result?.isEmpty != false else { throw OrbitError("Stale undo step") }
            print(result == nil ? "receipt:absent" : "receipt:saved")
            return
        }

        struct Turn: Decodable { let id: UUID; let cardID: String }
        struct Page: Decodable { let turn: Turn? }
        let page = try await collection.studyData(["action": "review", "command": ["op": "next", "deck": "1"]])
        guard args.count == 2, let turn = try JSONDecoder().decode(Page.self, from: page).turn else {
            throw OrbitError("Expected a disposable profile with a due card")
        }
        // Preserve the caller's ticket outside the doomed process without
        // writing anything to the collection or waiting for the grade.
        let start = "orbit-turn:\(turn.id.uuidString):\(turn.cardID)\n"
        FileHandle.standardError.write(Data(start.utf8))
        _ = try await collection.studyData(["action": "review", "command": [
            "op": "grade", "token": turn.id.uuidString, "grade": "good", "session": "interrupted"
        ]])
        throw OrbitError("The commit probe never fired")
    }
}
