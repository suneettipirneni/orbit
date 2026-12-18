import Foundation

// The signing key proves who may add devices. The seed key decrypts the
// starting copy. Neither travels in the public enrollment record.
struct Enrollment: Codable {
    let signingSeed: Data
    let owner: String
    let invite: OrbitInvite

    static func read(_ profile: URL) throws -> Self {
        let id = try String(contentsOf: profile.appending(path: "orbit-account"), encoding: .utf8)
        return try JSONDecoder().decode(Self.self, from: LinkKeychain.load("owner-" + id))
    }
}

extension Collection {
    func prepareEnrollment(_ url: URL, in stage: URL) throws {
        try OrbitLink.validate(url)
        let result = try call("OrbitProfile", [
            "action": "enroll", "folder": folder.path, "stage": stage.path,
            "url": url.absoluteString, "client": "ios"
        ])
        let id: String = try result.read("account")
        let link: Object = try result.read("link")
        let owner: Object = try result.read("owner")
        try LinkKeychain.saveData(JSONSerialization.data(withJSONObject: link), id: id)
        do {
            try LinkKeychain.saveData(JSONSerialization.data(withJSONObject: owner), id: "owner-" + id)
        } catch {
            LinkKeychain.remove(id)
            throw error
        }
    }
}

// The plan survives a lost POST response. An account-bound nonce returns
// the same URL on retry, so a different login cannot publish this copy.
enum EnrollmentStage {
    static let root = URL.applicationSupportDirectory.appending(path: ".orbit-enrollment")
    static let profile = root.appending(path: "profile")
    static let pending = root.appending(path: "pending")

    static func discard() throws {
        guard !FileManager.default.fileExists(atPath: pending.path) else { return }
        if let id = try? String(contentsOf: profile.appending(path: "orbit-account"), encoding: .utf8) {
            LinkKeychain.remove(id)
            LinkKeychain.remove("owner-" + id)
        }
        if FileManager.default.fileExists(atPath: root.path) { try FileManager.default.removeItem(at: root) }
    }

    static func material(renew: Bool) throws -> String {
        let owner = try Enrollment.read(OrbitPairing.paired)
        return String(decoding: try Backend().data("OrbitProfile", [
            "action": "pairingMaterial", "owner": try owner.bridgeValue(), "renew": renew
        ]), as: UTF8.self)
    }
}
