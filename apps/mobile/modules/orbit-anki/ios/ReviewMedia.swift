import Foundation

extension Collection {
    // Checking availability only needs this profile's immutable directory.
    // Keep filesystem work off the collection actor so grading never queues
    // behind it. The media worker publishes a file after verification, and
    // React will ask again when that installation is announced.
    nonisolated func reviewMediaReady(_ names: [String]) -> Bool {
        guard names.count <= 64 else { return false }
        let directory = folder.appending(path: "collection.media")
        return names.allSatisfy { name in
            guard !name.isEmpty, name != ".", name != "..",
                  !name.contains(where: { "/\\:\0".contains($0) }) else { return false }
            let file = directory.appending(component: name)
            guard let attributes = try? FileManager.default.attributesOfItem(atPath: file.path),
                  attributes[.type] as? FileAttributeType == .typeRegular,
                  let size = attributes[.size] as? NSNumber else { return false }
            return size.intValue > 0
        }
    }
}
