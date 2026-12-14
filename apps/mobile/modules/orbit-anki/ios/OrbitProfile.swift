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

    static func open() -> Collection {
        if selected { return Collection(folder: OrbitPairing.paired, requiresPairing: true) }
        #if DEBUG
        let replica = URL.documentsDirectory.appending(path: "Orbit Replica")
        if FileManager.default.fileExists(atPath: replica.appending(path: "orbit-sync.json").path) {
            return Collection(folder: replica, requiresPairing: true)
        }
        #endif
        return Collection(widgetFile: WidgetSnapshot.file)
    }

    static func choose(_ paired: Bool) throws {
        guard !paired || installed else { throw OrbitError("Pair this device first.") }
        UserDefaults.standard.set(paired, forKey: preference)
    }

    static func join(_ uri: String) async throws {
        guard let file = URL(string: uri), file.isFileURL, file.pathExtension.lowercased() == "orbit",
              let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 4096 else {
            throw OrbitError("Choose a local .orbit invitation.")
        }
        try await OrbitPairing.shared.install(Data(contentsOf: file))
        try choose(true)
    }
}
