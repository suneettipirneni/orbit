// Sending changes and asking for other devices' changes share a request.
// When there is nothing to send we can let the server hold it open until
// a peer writes. That is a long poll. A new local grade can interrupt the
// wait and send immediately. An interrupted wait says nothing about
// whether the phone is online. Let the caller distinguish cancellation
// from a real network failure.

import Foundation

final class RelaySession: NSObject, URLSessionTaskDelegate {
    static let shared = RelaySession()
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum RelayError: Error {
    case accessDenied
    case historyMismatch
    case serverStorageFull
    case updateRequired(RelayUpdate)

    // Even an empty pull checks device access. Recording that activity
    // can run out of space on the relay. The phone can still save grades,
    // so pause the affected channel without reporting a local save error.
    static func checkAccess(_ response: URLResponse) throws {
        switch (response as? HTTPURLResponse)?.statusCode {
        case 401: throw RelayError.accessDenied
        case 507: throw RelayError.serverStorageFull
        default: break
        }
    }
}

enum RelayUpdate: String, Encodable, Sendable {
    case app, server

    // Protocol 2 relays don't include a version in the 426 response.
    static func target(serverVersion: String?) -> Self {
        (Int(serverVersion ?? "") ?? 0) > RelayUpload.collectionProtocol ? .app : .server
    }
}

struct OrbitProgress: Encodable, Sendable {
    let cursor: Int
    let changed: Bool
    let more: Bool
    let pending: Int
    let conflicts: Int
    var receiving: Int? = nil
    var seedRemaining: Int? = nil
    var keys: [String]? = nil
    var accessDenied: Bool? = nil
    var updateRequired: RelayUpdate? = nil
    var historyMismatch: Bool? = nil
    var serverStorageFull: Bool? = nil
    var invalidPacket: Int? = nil
    var interrupted: Bool? = nil
    var reviewChanged: Bool? = nil

    // The relay couldn't supply an ordered page. There is nothing to
    // apply, but the user may have studied while we waited. Pass fresh
    // local counts across the Swift -> TypeScript bridge with the reason.
    //
    //   phone sends A        local queue [A]       cursor 41
    //   user answers B       local queue [A, B]    cursor 41
    //   relay replies 507    report pending = 2    cursor 41
    //
    // "more" asks the scheduler to send another request immediately.
    // Set it to false even when pending > 0. A second request can't
    // repair a full server. The other stream has its own scheduler.
    static func paused(_ error: RelayError, _ state: Object) throws -> OrbitProgress {
        var progress = try OrbitProgress(cursor: state.read("cursor"), changed: false, more: false,
                                         pending: state.read("pending"), conflicts: state.read("conflicts"),
                                         receiving: state["receiving"] as? Int, seedRemaining: state["seedRemaining"] as? Int)
        switch error {
        case .accessDenied: progress.accessDenied = true
        case .historyMismatch: progress.historyMismatch = true
        case .serverStorageFull: progress.serverStorageFull = true
        case .updateRequired(let target): progress.updateRequired = target
        }
        return progress
    }
}

// Both streams use the same bounded page format and redirect policy. Keep
// ownership of cancellation in each actor so a local edit interrupts only
// its own idle poll. No account keys or profile metadata go into the body.
struct RelayExchange: Sendable {
    let batch: [RelayUpload.Packet]
    private let seed: String?
    let media: Bool
    let task: Task<(Data, URLResponse), Error>
    let polling: Bool
    let cursor: Int
    let checkpoint: String?

    init(link: OrbitLink, pending: Object, wait: Bool, media: Bool = false, encoded: Bool = false,
         receipt: RelayUpload.Receipt? = nil) throws {
        self.media = media
        cursor = try pending.read("cursor")
        checkpoint = pending["checkpoint"] as? String
        if let checkpoint, !OrbitLink.validID(checkpoint) { throw OrbitError("Invalid sync checkpoint.") }
        if let receipt {
            guard checkpoint != nil, receipt.cursor > cursor, OrbitLink.validID(receipt.checkpoint) else {
                throw OrbitError("Invalid sync receipt.")
            }
        }
        let packets: [Object] = try pending.read("packets")
        polling = wait && packets.isEmpty
        seed = media && packets.isEmpty && !polling ? pending["seed"] as? String : nil
        let url = media ? link.url.deletingLastPathComponent().appending(path: "media") : link.url
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("base64", forHTTPHeaderField: "Orbit-Accept-Packets")
        let rows = try packets.map {
            RelayUpload.Packet(id: try $0.read("id"), body: try $0.read("body"))
        }
        batch = rows
        if media {
            if let seed, OrbitLink.validID(seed) {
                request.setValue(seed, forHTTPHeaderField: "Orbit-Seed")
            }
            // The Rust media journal supplies only opaque hex labels.
            for (key, field) in [("index", "Orbit-Media-Index"), ("want", "Orbit-Media-Want")] {
                if let hint = pending[key] as? String, !hint.isEmpty {
                    request.setValue(hint, forHTTPHeaderField: field)
                }
            }
        } else {
            request.setValue("1", forHTTPHeaderField: "Orbit-Delta")
        }
        let upload = RelayUpload(cursor: cursor, packets: rows, wait: polling, media: media, encoded: encoded,
                                 checkpoint: checkpoint, receipt: receipt)
        task = Task { [request] in
            var request = request
            request.httpBody = try upload.data()
            try Task.checkCancellation()
            return try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        }
    }

    func page() async throws -> RelayPage? {
        let result = await task.result
        if task.isCancelled { return nil }
        let (bytes, response) = try result.get()
        try RelayError.checkAccess(response)
        // An old relay rejects the new JSON field with 422. Dropping the
        // field on retry would silently turn off history checks. A modern
        // relay returns 412 when the saved sequence actually differs.
        if checkpoint != nil, let http = response as? HTTPURLResponse {
            if http.statusCode == 412 { throw RelayError.historyMismatch }
            if http.statusCode == 422 { throw RelayError.updateRequired(.server) }
        }
        if !media, let http = response as? HTTPURLResponse, http.statusCode == 426 {
            throw RelayError.updateRequired(.target(serverVersion: http.value(forHTTPHeaderField: "Orbit-Protocol")))
        }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw OrbitError("Sync unavailable.")
        }
        if let seed, (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Orbit-Seed") == seed {
            return RelayPage(initial: bytes, cursor: cursor)
        }
        var submitted = [String: String]()
        if !media {
            for packet in batch { submitted[packet.id] = packet.body }
        }
        return try RelayPage(bytes, cursor: cursor, media: media, submitted: submitted, checkpoint: checkpoint)
    }
}
