import Foundation
import WidgetKit

extension Collection {
    // WidgetKit can need a snapshot after React Native has suspended.
    // Coalesce edits and flush on backgrounding without a JS round trip.
    func widgetsChanged() {
        guard widgetFile != nil else { return }
        widgetRefresh?.cancel()
        widgetRefresh = Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            guard !Task.isCancelled else { return }
            await self?.flushWidgets()
        }
    }

    func flushWidgets() {
        guard widgetRefresh != nil || lastSnapshot?.isCurrent(at: .now) != true else { return }
        guard let widgetFile, let snapshot = try? widgetSnapshot() else { return }
        widgetRefresh?.cancel()
        widgetRefresh = nil
        guard snapshot != lastSnapshot else { return }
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

    private func widgetSnapshot() throws -> WidgetSnapshot {
        let tree = try decks()
        let timing = try studyTiming()
        let end = Date(timeIntervalSince1970: Double(timing.cutoff))
        let boundaries = try (-7 ... 0).map { offset in
            guard let date = Calendar.current.date(byAdding: .day, value: offset, to: end) else {
                throw OrbitError("Invalid study day.")
            }
            return Int(date.timeIntervalSince1970 * 1000)
        }
        let days = try reviewDays(boundaries)
        var forecast = Array(repeating: 0, count: 7)
        for row in try scheduledCounts(today: timing.today, cutoff: timing.cutoff) {
            forecast[row[0]] = row[1]
        }
        return WidgetSnapshot(
            dayStart: Date(timeIntervalSince1970: Double(boundaries[6]) / 1000), nextDay: end,
            newCards: tree.reduce(0) { $0 + $1.newCount },
            learning: tree.reduce(0) { $0 + $1.learnCount },
            review: tree.reduce(0) { $0 + $1.reviewCount },
            answers: days.map(\.count), studySeconds: (days.last?.milliseconds ?? 0) / 1000,
            forecast: forecast)
    }
}
