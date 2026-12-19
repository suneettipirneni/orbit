import Foundation
import WidgetKit

extension Collection {
    // WidgetKit can need a snapshot after React Native has suspended.
    // Coalesce edits and flush on backgrounding without a JS round trip.
    func widgetsChanged() {
        guard widgetFile != nil || sendWatchToday != nil else { return }
        widgetRefresh?.cancel()
        widgetRefresh = Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            guard !Task.isCancelled else { return }
            await self?.flushWidgets()
        }
    }

    func flushWidgets() {
        guard widgetRefresh != nil || lastSnapshot?.isCurrent(at: .now) != true else { return }
        guard widgetFile != nil || sendWatchToday != nil, let snapshot = try? widgetSnapshot() else { return }
        widgetRefresh?.cancel()
        widgetRefresh = nil
        guard snapshot != lastSnapshot else { return }
        sendWatchToday?(WatchToday(snapshot))
        guard let widgetFile else {
            lastSnapshot = snapshot
            return
        }
        do {
            try JSONEncoder().encode(snapshot).write(to: widgetFile, options: .atomic)
            lastSnapshot = snapshot
            #if !SWIFT_PACKAGE
            WidgetCenter.shared.reloadAllTimelines()
            #endif
        } catch {
            // A failed widget write must never fail a collection operation.
            lastSnapshot = nil
        }
    }

    struct Timing: Decodable, Sendable { let today, cutoff: Int }

    func studyTiming() throws -> Timing {
        try JSONDecoder().decode(Timing.self, from: studyData(["action": "timing"]))
    }

    func widgetSnapshot() throws -> WidgetSnapshot {
        let timing = try studyTiming()
        let end = Date(timeIntervalSince1970: Double(timing.cutoff))
        let boundaries = try (-7 ... 0).map { offset in
            guard let date = Calendar.current.date(byAdding: .day, value: offset, to: end) else {
                throw OrbitError("Invalid study day.")
            }
            return Int(date.timeIntervalSince1970 * 1000)
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .secondsSince1970
        return try decoder.decode(WidgetSnapshot.self, from: data("OrbitProfile", [
            "action": "widget", "today": timing.today, "cutoff": timing.cutoff, "boundaries": boundaries
        ]))
    }
}
