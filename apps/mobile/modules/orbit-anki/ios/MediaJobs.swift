// Saving a note can also save the exact image it references. The
// collection keeps a job describing that copy until the media worker
// confirms it has queued the bytes. A crash between those steps repeats
// the job. Rust remembers job IDs so a retry cannot upload an old version
// as a fresh replacement.

import Foundation

// Descriptors are the only values crossing actors. The collection owns
// the note transaction and the media actor owns all upload work.
struct SavedAttachments: Sendable {
    let jobs: Data
    let pending: Int
}

extension Collection {
    func savedAttachments(review: [String]) throws -> SavedAttachments {
        let batch = try call("OrbitSync", ["action": "mediaJobs", "review": review])
        let jobs: [Object] = try batch.read("jobs")
        return try SavedAttachments(jobs: JSONSerialization.data(withJSONObject: jobs), pending: batch.read("pending"))
    }

    func attachmentCount() throws -> Int {
        try call("OrbitSync", ["action": "mediaJobCount"]).read("pending")
    }

    func finishAttachments(_ ids: [String]) throws {
        try call("OrbitSync", ["action": "finishMediaJobs", "ids": ids])
    }
}
