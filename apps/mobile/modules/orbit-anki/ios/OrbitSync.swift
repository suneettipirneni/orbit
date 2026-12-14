import Foundation

struct OrbitLink: Decodable, Sendable {
    let key: String
    let token: String
    let url: URL

    static func read(_ folder: URL) throws -> OrbitLink? {
        let file = folder.appending(path: "orbit-sync.json")
        guard FileManager.default.fileExists(atPath: file.path) else { return nil }
        let link = try JSONDecoder().decode(Self.self, from: Data(contentsOf: file))
        guard link.url.scheme == "https" || (link.url.scheme == "http" && link.url.host == "127.0.0.1"),
              link.url.user == nil, link.url.password == nil,
              link.url.path == "/v1/changes", link.url.query == nil, link.url.fragment == nil,
              link.key != link.token, link.token.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
        else { throw OrbitError("Invalid Orbit Sync configuration.") }
        return link
    }
}

private final class RelaySession: NSObject, URLSessionTaskDelegate {
    static let shared = RelaySession()
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

private struct Page: Decodable {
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
}

extension Collection {
    // A single page per call. The actor is free for local commands at every
    // network await. Only ciphertext and a cursor leave the native module.
    func syncOrbit(wait: Bool) async throws -> OrbitProgress? {
        try openIfNeeded()
        guard let link = orbitLink else { return nil }
        guard !exchanging else { throw OrbitError("Sync is in progress.") }
        exchanging = true
        defer { exchanging = false }
        var request = URLRequest(url: link.url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("Bearer " + link.token, forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var pending = try call("OrbitSync", ["action": "pending"])
        let packets: [Object] = try pending.read("packets")
        pending["wait"] = wait && packets.isEmpty
        var cursor: Int = try pending.read("cursor")
        request.httpBody = try JSONSerialization.data(withJSONObject: pending)
        let task = Task { [request] in
            try await URLSession.shared.data(for: request, delegate: RelaySession.shared)
        }
        if wait && packets.isEmpty { idleRequest = task }
        let result = await task.result
        idleRequest = nil
        if task.isCancelled {
            let state = try call("OrbitSync", ["action":"status"])
            return OrbitProgress(cursor: cursor, changed: false, more: true,
                                 pending: try state.read("pending"), conflicts: try state.read("conflicts"))
        }
        let (bytes, response) = try result.get()
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw OrbitError("Sync unavailable.") }
        let page = try JSONDecoder().decode(Page.self, from: bytes)
        guard page.head >= cursor, page.changes.count <= 64,
              !page.changes.isEmpty || page.head == cursor else { throw OrbitError("Invalid sync page.") }
        var changed = false
        for row in page.changes {
            try Task.checkCancellation()
            guard row.cursor == cursor + 1, row.cursor <= page.head else { throw OrbitError("Missing sync operation.") }
            let touched = try applyOrbit(row.cursor, id: row.id, body: row.body)
            changed = changed || touched
            cursor = row.cursor
            await Task.yield()
        }
        let status = try call("OrbitSync", ["action": "status"])
        let count: Int = try status.read("pending")
        return OrbitProgress(cursor: cursor, changed: changed, more: cursor < page.head || count > 0,
                             pending: count, conflicts: try status.read("conflicts"))
    }

    func applyOrbit(_ cursor: Int, id: String, body: String) throws -> Bool {
        let result = try call("OrbitSync", [
            "action": "apply", "cursor": cursor, "packet": ["id": id, "body": body]
        ])
        let keys: [String] = try result.read("changed")
        guard !keys.isEmpty else { return false }
        invalidateRemoteChanges(keys)
        widgetsChanged()
        return true
    }
}
