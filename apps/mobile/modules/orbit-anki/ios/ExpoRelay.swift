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

struct RelayReply: Sendable {
    let status: Int
    let headers: [String: String]
    let body: Data
}

// The shared client controls the wire format. Only this actor can attach a
// credential, and only to the two streams or a single sealed seed object.
extension Collection {
    func relayEndpoint() throws -> String {
        try openIfNeeded()
        guard let link = orbitLink else { throw OrbitError("No paired collection.") }
        return link.url.absoluteString
    }

    func relayRequest(_ id: Int, url: String, headers: [String: String], body: String?, snapshot: Bool = false) async throws -> RelayReply {
        try openIfNeeded()
        // A user-requested rebuild works on a private copy that inherits
        // the background pause marker. The live profile always honors it.
        guard let link = orbitLink, try snapshot || !transfersPaused(), relayTasks[id] == nil else {
            throw OrbitError("Sync request unavailable.")
        }
        let base = link.url.deletingLastPathComponent()
        let endpoint: URL
        if body != nil {
            endpoint = url == link.url.absoluteString ? link.url : base.appending(path: "media")
        } else {
            let digest = String(url.suffix(64))
            guard OrbitLink.validID(digest) else { throw OrbitError("Invalid attachment identifier.") }
            endpoint = base.appending(path: "objects").appending(path: digest)
        }
        guard endpoint.absoluteString == url else { throw OrbitError("Unexpected sync endpoint.") }
        let task = Task.detached {
            var request = URLRequest(url: endpoint, cachePolicy: .reloadIgnoringLocalCacheData,
                                     timeoutInterval: body == nil ? 30 : 15)
            request.httpShouldHandleCookies = false
            request.httpMethod = body == nil ? "GET" : "POST"
            request.httpBody = body.map { Data($0.utf8) }
            for name in ["Content-Type", "Orbit-Delta", "Orbit-Accept-Packets", "Orbit-Media-Index",
                         "Orbit-Media-Want", "Orbit-Seed"] {
                request.setValue(headers[name], forHTTPHeaderField: name)
            }
            request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
            try Task.checkCancellation()
            let (data, response) = try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
            guard let http = response as? HTTPURLResponse else { throw OrbitError("Invalid relay response.") }
            var fields = [String: String]()
            for name in ["Orbit-Protocol", "Orbit-Seed", "Content-Length"] {
                fields[name] = http.value(forHTTPHeaderField: name)
            }
            return RelayReply(status: http.statusCode, headers: fields, body: data)
        }
        relayTasks[id] = task
        defer { relayTasks[id] = nil }
        return try await task.value
    }

    func cancelRelay(_ id: Int) { relayTasks[id]?.cancel() }
}
