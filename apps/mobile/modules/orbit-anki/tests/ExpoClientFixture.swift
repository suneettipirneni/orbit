import Foundation
import Testing
@testable import OrbitAnki

// In SwiftPM the fixture server runs @orbit/sync-client/expo. This is just
// the module boundary. Keys and all relay requests stay on the Swift side.
struct ExpoClientFixture {
    struct Page: Decodable {
        let cursor, pending, conflicts: Int
        let changed, more: Bool
        let seedRemaining, receiving: Int?
        let keys: [String]?
        let accessDenied: Bool?
    }
    private let id = UUID().uuidString
    let phone: Collection
    let journal: OrbitMedia?

    init(_ phone: Collection, journal: OrbitMedia? = nil) {
        self.phone = phone
        self.journal = journal
    }

    func collection() async throws -> Page {
        try await run(channel: "collection")
    }

    func media(wait: Bool = false) async throws -> Page {
        try await run(channel: "media", wait: wait)
    }

    static func install(_ invitation: Data, at target: URL, mode: OrbitPairing.Installation = .fresh) async throws {
        let plan = try await OrbitPairing.shared.prepare(invitation, at: target, mode: mode)
        let fixture = ExpoClientFixture(Collection(folder: target))
        let json = String(decoding: try JSONEncoder().encode(plan), as: UTF8.self)
        do {
            let _: Bool? = try await fixture.run(channel: "snapshot", plan: json)
        } catch {
            try? await OrbitPairing.shared.finish(plan.id, publish: false)
            throw error
        }
    }

    private func run<T: Decodable>(channel: String, wait: Bool = false, plan: String? = nil) async throws -> T {
        let endpoint = try #require(ProcessInfo.processInfo.environment["ORBIT_TEST_SEED"])
        let url = try #require(URL(string: endpoint))
        try #require(url.host == "127.0.0.1")
        var request = URLRequest(url: url.appending(path: "client"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        let media = if let journal { journal } else { await phone.transfers }
        var message: Object = ["channel": channel, "wait": wait]
        message["plan"] = plan
        let pairing = OrbitPairing.shared
        while true {
            message["id"] = id
            request.httpBody = try JSONSerialization.data(withJSONObject: message)
            let (bytes, _) = try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
            let call = try #require(JSONSerialization.jsonObject(with: bytes) as? Object)
            let args: [Any] = try call.read("args")
            func arg<V>(_ index: Int) throws -> V {
                guard args.indices.contains(index), let value = args[index] as? V else { throw OrbitError("Invalid fixture call.") }
                return value
            }
            let value: Any
            switch try call.read("method") as String {
            case "done":
                let data = try JSONSerialization.data(withJSONObject: args[0], options: .fragmentsAllowed)
                return try JSONDecoder().decode(T.self, from: data)
            case "error": throw OrbitError(try arg(0))
            case "endpoint": value = try await phone.relayEndpoint()
            case "pending": value = try await phone.pendingPage(arg(0), after: args[1] as? String)
            case "status": value = try await phone.orbitLocalStatus()
            case "apply": value = try await phone.applyEntries(arg(0))
            case "mediaStatus": value = try await media.localStatus(owner: phone)
            case "plan": value = try await media.plan(owner: phone)
            case "mediaApply": value = try await media.apply(owner: phone, cursor: arg(0), id: arg(1), body: arg(2))
            case "preview": value = try await media.preview(owner: phone, head: arg(0), entries: arg(1), checkpoint: arg(2))
            case "seed":
                let data = (args[1] as? String).flatMap { Data(base64Encoded: $0) }
                value = try await media.seed(owner: phone, id: arg(0), bytes: data)
            case "request", "probe":
                let reply: RelayReply
                if channel == "snapshot" {
                    reply = try await pairing.request(arg(0), headers: arg(1), body: arg(2))
                } else {
                    reply = try await phone.relayRequest(arg(0), url: arg(1), headers: arg(2), body: args[3] as? String)
                }
                var result: Object = ["status": reply.status, "headers": reply.headers]
                if reply.headers["Orbit-Seed"] != nil || args.last is NSNull {
                    result["binary"] = reply.body.base64EncodedString()
                } else {
                    result["body"] = String(decoding: reply.body, as: UTF8.self)
                }
                value = result
            case "recovery": value = try await pairing.recoveryStore(arg(0)).recoveryPending()
            case "snapshotStatus": value = try await pairing.recoveryStore(arg(0)).orbitLocalStatus()
            case "snapshotApply": value = try await pairing.recoveryStore(arg(0)).applyEntries(arg(1))
            case "finish":
                try await pairing.finish(arg(0), publish: arg(1))
                value = NSNull()
            default: throw OrbitError("Unknown Expo fixture call.")
            }
            message = ["value": value]
        }
    }
}
