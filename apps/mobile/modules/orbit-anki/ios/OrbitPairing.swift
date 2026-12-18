import Foundation

// Each attempt has its own backend. Rust owns the unpublished database,
// journal and recovery state. Only the public plan crosses the JS bridge.
actor OrbitPairing {
    static let shared = OrbitPairing()
    static let paired = URL.applicationSupportDirectory.appending(path: "Orbit Paired")
    enum Installation: String { case fresh, rotate, rebuild, recover }
    struct Plan: Codable, Sendable {
        let id: String
        let url: URL
        let confirmed: OrbitInvite.Confirmed?
        let rebuild: Bool
    }

    private struct Stage {
        let core: Backend
        let target, cache: URL
        let pending: String?
        let link: OrbitLink
        let plan: Plan?
        let account: String?
    }
    private var staged: Stage?
    private var busy = false

    private func start(_ bytes: Data, _ target: URL, _ mode: Installation) async throws -> Stage {
        guard !busy, staged == nil else { throw OrbitError("Pairing is already in progress.") }
        busy = true
        defer { busy = false }
        let invite = try OrbitInvite.decode(bytes)
        let core = try Backend()
        var input: Object = ["mode": mode.rawValue, "target": target.path, "invite": try invite.bridgeValue()]
        if mode == .rotate || mode == .rebuild { input["old"] = try OrbitLink.read(target)?.bridgeValue() }
        struct Paths: Decodable { let cache: String }
        let cache = URL(fileURLWithPath: try core.install("begin", input, as: Paths.self).cache)
        let (device, pending) = try await invite.claim(at: target)
        try await device.download(core, into: cache)
        try Task.checkCancellation()
        struct Result: Decodable { let link: OrbitLink; let plan: Plan?; let account: String? }
        let result = try core.install("stage", as: Result.self)
        try result.link.validate()
        return Stage(core: core, target: target, cache: cache, pending: pending,
                     link: result.link, plan: result.plan, account: result.account)
    }

    func recover(_ invitation: Data, at target: URL = paired) async throws {
        guard let account = try LinkRecovery.missingAccount(in: target) else {
            throw OrbitError("This collection still has its Orbit Sync keys.")
        }
        let stage = try await start(invitation, target, .recover)
        guard try LinkRecovery.missingAccount(in: target) == account else {
            throw OrbitError("The selected profile changed during recovery.")
        }
        try LinkKeychain.save(stage.link, id: account)
        cleanup(stage)
    }

    func prepare(_ invitation: Data, at target: URL = paired, mode: Installation = .fresh) async throws -> Plan {
        let stage = try await start(invitation, target, mode)
        guard let plan = stage.plan else { throw OrbitError("Missing installation plan.") }
        staged = stage
        return plan
    }

    private func stage(_ id: String) throws -> Stage {
        guard let staged, staged.plan?.id == id else { throw OrbitError("No matching staged collection.") }
        return staged
    }

    enum Recovery: String { case pending, status, apply }
    func recovery(_ id: String, _ step: Recovery, _ payload: String? = nil) throws -> String {
        var request: Object = ["action": "installation", "step": step.rawValue]
        request["payload"] = payload
        return String(decoding: try stage(id).core.data("OrbitProfile", request), as: UTF8.self)
    }

    func request(_ id: String, headers: [String: String], body: String) async throws -> RelayReply {
        let snapshot = try stage(id)
        _ = try snapshot.core.data("OrbitProfile", ["action": "installation", "step": "probe", "body": body])
        let reply = try await RelaySession.send(snapshot.link.url, token: snapshot.link.token, headers: headers, body: body)
        if reply.status == 200 {
            _ = try stage(id).core.data("OrbitProfile", ["action": "installation", "step": "accepted"])
        }
        return reply
    }

    func finish(_ id: String, publish: Bool) throws {
        let snapshot = try stage(id)
        staged = nil
        guard publish else { return }
        guard let account = snapshot.account else { throw OrbitError("Missing account.") }
        struct Handoff: Decodable { let stage: String; let replace: Bool }
        var input: Object = [:]
        input["old"] = try OrbitLink.read(snapshot.target)?.bridgeValue()
        let handoff = try snapshot.core.install("finish", input, as: Handoff.self)
        let folder = URL(fileURLWithPath: handoff.stage)
        var saved = false
        do {
            try Task.checkCancellation()
            try LinkKeychain.save(snapshot.link, id: account)
            saved = true
            if handoff.replace {
                guard renamex_np(folder.path, snapshot.target.path, UInt32(RENAME_SWAP)) == 0 else {
                    throw OrbitError("Couldn’t switch profiles. Your original collection is still in place.")
                }
            } else {
                try FileManager.default.moveItem(at: folder, to: snapshot.target)
            }
        } catch {
            if saved { LinkKeychain.remove(account) }
            try? FileManager.default.removeItem(at: folder)
            throw error
        }
        cleanup(snapshot)
    }

    private func cleanup(_ stage: Stage) {
        if let pending = stage.pending { LinkKeychain.remove(pending) }
        try? FileManager.default.removeItem(at: stage.cache)
    }
}
