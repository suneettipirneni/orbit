// Saving a note can also save the exact image it references. The
// collection keeps a job describing that copy until the media worker
// confirms it has queued the bytes. A crash between those steps repeats
// the job. Rust remembers job IDs so a retry cannot upload an old version
// as a fresh replacement.

import Foundation

extension Collection {
    // Use the same validated link for both actors. Looking up Keychain
    // separately on each poll could pair a newly replaced account file
    // with the previous collection's open database and attachment jobs.
    func attachmentLink(for directory: URL) throws -> OrbitLink? {
        guard directory == folder else { throw OrbitError("Attachment folder belongs to another profile.") }
        try openIfNeeded()
        return orbitLink
    }

    func savedAttachments(review: [String]) throws -> String {
        let batch = try data("OrbitSync", ["action": "mediaJobs", "review": review])
        return String(decoding: batch, as: UTF8.self)
    }

    func attachmentCount() throws -> Int {
        try call("OrbitSync", ["action": "mediaJobCount"]).read("pending")
    }

    func finishAttachments(_ ids: [String]) throws {
        try call("OrbitSync", ["action": "finishMediaJobs", "ids": ids])
    }
}
