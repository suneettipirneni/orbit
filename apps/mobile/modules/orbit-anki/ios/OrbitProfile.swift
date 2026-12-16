// A card ID alone cannot identify a card across profiles. Both libraries
// could contain a card numbered 17. Selecting a profile takes effect when
// the next collection opens. That keeps an answer from the previous screen
// from being written into the newly paired collection.

import Foundation

// A workspace and its outstanding review tokens belong to one collection.
// Persist only the next selection. Never redirect a live actor to another DB.
enum OrbitProfile {
    static let preference = "orbit.paired.selected"

    static var installed: Bool {
        FileManager.default.fileExists(atPath: OrbitPairing.paired.appending(path: "orbit-account").path)
    }

    static var selected: Bool {
        // A missing account file must not silently switch the next grade
        // to the user's original library. Keep the explicit selection.
        UserDefaults.standard.bool(forKey: preference)
    }

    static func open(tablesChanged: @escaping @Sendable ([String]) -> Void = { _ in }) -> Collection {
        if selected { return Collection(folder: OrbitPairing.paired, requiresPairing: true, tablesChanged: tablesChanged) }
        #if DEBUG
        let replica = URL.documentsDirectory.appending(path: "Orbit Replica")
        if FileManager.default.fileExists(atPath: replica.appending(path: "orbit-sync.json").path) {
            return Collection(folder: replica, requiresPairing: true, tablesChanged: tablesChanged)
        }
        #endif
        return Collection(widgetFile: WidgetSnapshot.file, tablesChanged: tablesChanged)
    }

    static func choose(_ paired: Bool) throws {
        guard !paired || installed else { throw OrbitError("Pair this device first.") }
        UserDefaults.standard.set(paired, forKey: preference)
    }

    enum Installation { case pair, recover, rotate, rebuild }

    static func join(_ uri: String, mode: Installation = .pair) async throws {
        guard let file = URL(string: uri), file.isFileURL, file.pathExtension.lowercased() == "orbit",
              let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 4096 else {
            throw OrbitError("Choose a local .orbit invitation.")
        }
        let invitation = try Data(contentsOf: file)
        switch mode {
        case .recover:
            try await OrbitPairing.shared.recover(invitation)
        case .rebuild:
            try await OrbitPairing.shared.install(invitation, mode: .rebuild)
        case .rotate:
            try await OrbitPairing.shared.install(invitation, mode: .rotate)
        case .pair:
            try await OrbitPairing.shared.install(invitation)
        }
        try choose(true)
    }
}

// The picker changes the *next* profile. Keep the setting beside the
// database that is actually open so switching to the original collection
// cannot resume a paired copy. Only this actor knows the private folder.
// Scheduling, retry and the React subscription live in TypeScript.
extension Collection {
    static func pauseMarker(in folder: URL) -> URL { folder.appending(path: "orbit-sync.paused") }
    private var pauseFile: URL { Self.pauseMarker(in: folder) }

    func orbitPause(_ value: Bool?) async throws -> Bool? {
        try openIfNeeded()
        guard orbitLink != nil else { return nil }
        if let value {
            if value {
                try Data().write(to: pauseFile, options: .atomic)
                idleRequest?.cancel()
                orbitReadAhead.discard()
                await transfers.wake()
            } else {
                do { try FileManager.default.removeItem(at: pauseFile) }
                catch CocoaError.fileNoSuchFile { }
            }
        }
        return try transfersPaused()
    }

    // A locked or unreadable folder cannot grant permission to send.
    func transfersPaused() throws -> Bool {
        do {
            _ = try FileManager.default.attributesOfItem(atPath: pauseFile.path)
            return true
        } catch CocoaError.fileReadNoSuchFile { return false }
          catch CocoaError.fileNoSuchFile { return false }
    }
}
