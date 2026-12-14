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

enum RelayError: Error { case accessDenied }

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

    static func denied(_ state: Object) throws -> OrbitProgress {
        try OrbitProgress(cursor: state.read("cursor"), changed: false, more: false,
                          pending: state.read("pending"), conflicts: state.read("conflicts"),
                          receiving: state["receiving"] as? Int, seedRemaining: state["seedRemaining"] as? Int, accessDenied: true)
    }
}

// Both streams use the same bounded page format and redirect policy. Keep
// ownership of cancellation in each actor so a local edit interrupts only
// its own idle poll. No account keys or profile metadata go into the body.
struct RelayExchange: Sendable {
    private let submitted: [String: String]
    private let seed: String?
    let media: Bool
    let task: Task<(Data, URLResponse), Error>
    let polling: Bool
    let cursor: Int

    init(link: OrbitLink, pending: Object, wait: Bool, media: Bool = false) throws {
        self.media = media
        cursor = try pending.read("cursor")
        let packets: [Object] = try pending.read("packets")
        polling = wait && packets.isEmpty
        seed = media && packets.isEmpty && !polling ? pending["seed"] as? String : nil
        let url = media ? link.url.deletingLastPathComponent().appending(path: "media") : link.url
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var payload: Object = [
            "cursor": cursor, "packets": packets, "wait": polling
        ]
        var bodies = [String: String]()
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
            payload["protocol"] = 2
            for packet in packets {
                let id: String = try packet.read("id")
                let body: String = try packet.read("body")
                bodies[id] = body
            }
        }
        submitted = bodies
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)
        task = Task { [request] in
            try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        }
    }

    func page() async throws -> RelayPage? {
        let result = await task.result
        if task.isCancelled { return nil }
        let (bytes, response) = try result.get()
        if (response as? HTTPURLResponse)?.statusCode == 401 { throw RelayError.accessDenied }
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw OrbitError("Sync unavailable.")
        }
        if let seed, (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Orbit-Seed") == seed {
            return RelayPage(initial: bytes, cursor: cursor)
        }
        return try RelayPage(bytes, cursor: cursor, media: media, submitted: submitted)
    }
}
