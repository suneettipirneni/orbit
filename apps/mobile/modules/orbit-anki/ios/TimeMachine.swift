import Foundation

struct HistoryEvent: Codable, Sendable {
    let ref: StudyRef
    let field: String
    let before: String
    let after: String
    let source: String
    var time: Date = .now
}

// A review writes one line. It never needs to rewrite a month's worth of history.
extension Collection {
    private var historyFolder: URL { folder.appending(path: "Time Machine") }

    private func journals() throws -> [URL] {
        let files = FileManager.default
        try files.createDirectory(at: historyFolder, withIntermediateDirectories: true)
        let cutoff = Int(Date.now.timeIntervalSince1970 / 86400) - 30
        var result = [URL]()
        for url in try files.contentsOfDirectory(at: historyFolder, includingPropertiesForKeys: nil) {
            guard url.pathExtension == "jsonl", let day = Int(url.deletingPathExtension().lastPathComponent) else { continue }
            if day < cutoff { try files.removeItem(at: url) }
            else { result.append(url) }
        }
        return result.sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    func history(since: Date? = nil) throws -> [HistoryEvent] {
        let start = max(since ?? .distantPast, Date.now.addingTimeInterval(-30 * 86400))
        let decoder = JSONDecoder()
        var events = [HistoryEvent]()
        for file in try journals() {
            guard let day = Int(file.deletingPathExtension().lastPathComponent),
                  day >= Int(start.timeIntervalSince1970 / 86400) else { continue }
            for line in try Data(contentsOf: file).split(separator: UInt8(10)) {
                // Older and small batches are arrays. Compressed batches are JSON
                // base64 strings, so both forms can share the same daily journal.
                let bytes: Data
                if line.first == 34 {
                    let packed = try decoder.decode(Data.self, from: Data(line))
                    bytes = try (packed as NSData).decompressed(using: .zlib) as Data
                } else {
                    bytes = Data(line)
                }
                let batch = try decoder.decode([HistoryEvent].self, from: bytes)
                events += batch.filter { $0.time >= start }
            }
        }
        return events
    }

    func clearHistory() throws {
        for file in try journals() { try FileManager.default.removeItem(at: file) }
        inverses.removeAll()
        tablesChanged(["tables": ["timeline"]])
    }

    func record(_ events: [HistoryEvent], step: Int? = nil) throws {
        guard !events.isEmpty else { return }
        let day = Int(Date.now.timeIntervalSince1970 / 86400)
        let file = historyFolder.appending(path: "\(day).jsonl")
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        var line = try encoder.encode(events)
        if line.count >= 256, let packed = try? (line as NSData).compressed(using: .zlib) {
            let candidate = try encoder.encode(packed as Data)
            if candidate.count < line.count { line = candidate }
        }
        line.append(10)
        if !FileManager.default.fileExists(atPath: file.path) {
            _ = try journals()
            try line.write(to: file, options: .atomic)
        } else {
            let handle = try FileHandle(forWritingTo: file)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: line)
        }
        tablesChanged(["tables": ["timeline"]])
        if let step {
            inverses[step] = events
            if inverses.count > 100, let first = inverses.keys.min() { inverses.removeValue(forKey: first) }
        }
    }

    func recordUndo(_ counter: Int) {
        guard let batch = inverses.removeValue(forKey: counter) else { return }
        try? record(batch.map { HistoryEvent(ref: $0.ref, field: $0.field, before: $0.after,
                                            after: $0.before, source: "Undo") })
    }
}
