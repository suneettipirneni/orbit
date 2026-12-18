import Foundation

extension Backend {
    // Read Keychain here. The core checks for a partial restore before
    // opening Anki, then verifies the stream identity before enabling writes.
    func openProfile(in folder: URL, requiresPairing: Bool, recovering: OrbitLink? = nil) throws -> OrbitLink? {
        let link = try recovering ?? OrbitLink.read(folder)
        var request: Object = ["action": "open", "folder": folder.path, "required": requiresPairing]
        request["key"] = link?.key
        _ = try data("OrbitProfile", request)
        return link
    }
}
