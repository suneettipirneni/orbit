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

struct RelayPage: Decodable, Sendable {
    struct Entry: Decodable {
        let cursor: Int
        let id: String
        let body: String
    }
    let head: Int
    let changes: [Entry]
}

struct OrbitProgress: Encodable, Sendable {
    let cursor: Int
    let changed: Bool
    let more: Bool
    let pending: Int
    let conflicts: Int
    var receiving: Int? = nil
}

// Both streams use the same bounded page format and redirect policy. Keep
// ownership of cancellation in each actor so a local edit interrupts only
// its own idle poll. No account keys or profile metadata go into the body.
struct RelayExchange: Sendable {
    let task: Task<(Data, URLResponse), Error>
    let polling: Bool
    let cursor: Int

    init(link: OrbitLink, pending: Object, wait: Bool, media: Bool = false) throws {
        cursor = try pending.read("cursor")
        let packets: [Object] = try pending.read("packets")
        polling = wait && packets.isEmpty
        let url = media ? link.url.deletingLastPathComponent().appending(path: "media") : link.url
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: [
            "cursor": cursor, "packets": packets, "wait": polling
        ])
        task = Task { [request] in
            try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        }
    }

    func page() async throws -> RelayPage? {
        let result = await task.result
        if task.isCancelled { return nil }
        let (bytes, response) = try result.get()
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw OrbitError("Sync unavailable.")
        }
        let page = try JSONDecoder().decode(RelayPage.self, from: bytes)
        guard page.head >= cursor, page.changes.count <= 64,
              !page.changes.isEmpty || page.head == cursor else {
            throw OrbitError("Invalid sync page.")
        }
        var expected = cursor
        for row in page.changes {
            guard row.cursor > expected, row.cursor <= page.head, row.cursor - expected == 1 else {
                throw OrbitError("Missing sync operation.")
            }
            expected = row.cursor
        }
        return page
    }
}
