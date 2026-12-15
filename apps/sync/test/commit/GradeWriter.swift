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
            let result = try await collection.gradeResult(token, .good, session: "reopened")
            // A fresh owner cannot offer Undo for a lost session.
            guard result?.isEmpty != false else { throw OrbitError("Stale undo step") }
            print(result == nil ? "receipt:absent" : "receipt:saved")
            return
        }

        guard args.count == 2, let turn = try await collection.next("1") else {
            throw OrbitError("Expected a disposable profile with a due card")
        }
        // Preserve the caller's ticket outside the doomed process without
        // writing anything to the collection or waiting for the grade.
        let start = "orbit-turn:\(turn.id.uuidString):\(turn.cardID)\n"
        FileHandle.standardError.write(Data(start.utf8))
        try await collection.grade(turn.id, .good, session: "interrupted")
        throw OrbitError("The commit probe never fired")
    }
}
