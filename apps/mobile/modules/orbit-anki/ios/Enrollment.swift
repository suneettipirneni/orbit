import CryptoKit
import Foundation

private extension Data {
    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

// The signing key proves who may add devices. The seed key decrypts the
// starting copy. Neither travels in the public enrollment record.
struct Enrollment: Codable {
    let signingSeed: Data
    let owner: String
    let invite: OrbitInvite

    static func random() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).hex }
    }

    // Match pairing/membership.ts byte for byte. The empty last line
    // marks a direct owner signature. The invitation's private key lets
    // the server delegate to one new device when it claims the code.
    func grant(_ role: String, _ client: String, _ token: String) throws -> [String: String] {
        let signer = try Curve25519.Signing.PrivateKey(rawRepresentation: signingSeed)
        let verifier = SHA256.hash(data: Data(token.utf8)).hex
        var delegate = ""
        if role == "invite" {
            let bytes = stride(from: 0, to: 64, by: 2).compactMap {
                UInt8(token.dropFirst($0).prefix(2), radix: 16)
            }
            delegate = try Curve25519.Signing.PrivateKey(rawRepresentation: Data(bytes)).publicKey.rawRepresentation.hex
        }
        let lines = ["Orbit/membership/v1", signer.publicKey.rawRepresentation.hex, role, verifier, delegate, ""]
        let signature = try signer.signature(for: Data(lines.joined(separator: "\n").utf8))
        return ["role": role, "client": client, "verifier": verifier, "delegate": delegate, "signature": signature.hex]
    }

    static func read(_ profile: URL) throws -> Self {
        let id = try String(contentsOf: profile.appending(path: "orbit-account"), encoding: .utf8)
        return try JSONDecoder().decode(Self.self, from: LinkKeychain.load("owner-" + id))
    }
}

extension Collection {
    // VACUUM INTO includes committed WAL pages. Copying collection.anki2
    // directly while Anki has it open could miss the most recent grades.
    // Only enable the sync log on the new database. The original remains
    // usable offline after cancellation or a failed upload.
    func prepareEnrollment(_ url: URL, in stage: URL) throws -> String {
        let files = FileManager.default
        let profile = stage.appending(path: "profile")
        let objects = stage.appending(path: "objects")
        let key = Enrollment.random()
        let token = Enrollment.random()
        try OrbitLink.validate(url, token: token)
        try files.createDirectory(at: stage, withIntermediateDirectories: false)
        try files.createDirectory(at: profile, withIntermediateDirectories: false)
        try files.createDirectory(at: objects, withIntermediateDirectories: false)
        try call("OrbitProfile", ["action": "snapshot", "destination": profile.appending(path: "collection.anki2").path])
        guard orbitLink == nil else { throw OrbitError("Already paired.") }
        for name in ["collection.media", "study-sets.json"] {
            let source = folder.appending(path: name)
            if files.fileExists(atPath: source.path) {
                try files.copyItem(at: source, to: profile.appending(path: name))
            }
        }
        let copy = try Backend()
        _ = try copy.openProfile(in: profile, requiresPairing: false)
        _ = try copy.data("OrbitSync", ["action": "enable", "key": key])
        _ = try copy.data("CloseCollection", [:])

        let writer = SeedWriter(objects: objects)
        let manifest = try writer.snapshot(profile, key: key)
        let secret = writer.secret.withUnsafeBytes { Data($0) }
        let signer = Curve25519.Signing.PrivateKey()
        let invite = OrbitInvite(version: 2, url: url, token: Enrollment.random(), manifest: manifest,
                                 secret: secret, base: nil)
        let enrollment = Enrollment(signingSeed: signer.rawRepresentation, owner: Enrollment.random(), invite: invite)
        let grants = try [enrollment.grant("owner", "owner", enrollment.owner),
                          enrollment.grant("device", "ios", token),
                          enrollment.grant("invite", "invitation", invite.token)]
        let plan: Object = ["generation": signer.publicKey.rawRepresentation.hex, "manifest": manifest,
                            "grants": grants, "ids": try files.contentsOfDirectory(atPath: objects.path)]
        let data = try JSONSerialization.data(withJSONObject: plan)
        let id = UUID().uuidString
        try Data(id.utf8).write(to: profile.appending(path: "orbit-account"))
        try LinkKeychain.save(OrbitLink(key: key, token: token, url: url, seedKey: secret.hex), id: id)
        try LinkKeychain.saveData(JSONEncoder().encode(enrollment), id: "owner-" + id)
        return String(decoding: data, as: UTF8.self)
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
        let saved = try Enrollment.read(OrbitPairing.paired)
        let invite = saved.invite
        let token = renew ? Enrollment.random() : invite.token
        let proof = try saved.grant("invite", "invitation", token)
        let ownerID = SHA256.hash(data: Data(saved.owner.utf8)).hex.prefix(16)
        let fields: Object = [
            "ownerId": String(ownerID), "ownerToken": saved.owner, "verifier": proof["verifier"]!, "proof": proof,
            "invite": ["version": 2, "url": invite.url.absoluteString, "token": token,
                       "manifest": invite.manifest, "secret": invite.secret.base64EncodedString()] as Object
        ]
        return String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self)
    }
}
