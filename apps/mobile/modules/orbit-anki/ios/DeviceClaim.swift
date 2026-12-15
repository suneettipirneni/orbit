// The invitation registers a device once. If the relay accepts the claim
// and the phone closes before receiving the reply, a new random key would
// look like a second device trying to reuse the invitation. Save the first
// choice in Keychain. Scope it to this server, invitation and destination
// so retrying can prove it is the same installation.

import CryptoKit
import Foundation

extension OrbitInvite {
    // Save the proposed device key before sending its verifier. A lost
    // response or interrupted install retries the same single-use claim.
    func claim(at target: URL) async throws -> (OrbitInvite, String?) {
        if version == 1 { return (self, nil) }
        let scope = try JSONEncoder().encode([url.absoluteString, token, target.path])
        let id = "pair-" + SHA256.hash(data: scope).hex
        let key: String
        if let bytes = try LinkKeychain.lookup(id) {
            key = String(decoding: bytes, as: UTF8.self)
        } else {
            key = SymmetricKey(size: .bits256).withUnsafeBytes { SHA256.hash(data: Data($0)).hex }
            try LinkKeychain.saveData(Data(key.utf8), id: id)
        }
        try OrbitLink.validate(url, token: key)
        let endpoint = url.deletingLastPathComponent().appending(path: "pair")
        var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode([
            "client": "ios", "verifier": SHA256.hash(data: Data(key.utf8)).hex
        ])
        let (_, response) = try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        guard (response as? HTTPURLResponse)?.statusCode == 204 else {
            throw OrbitError("Couldn’t pair. Check account approval and whether the invitation is still valid.")
        }
        return (OrbitInvite(version: version, url: url, token: key, manifest: manifest, secret: secret, base: base), id)
    }
}
