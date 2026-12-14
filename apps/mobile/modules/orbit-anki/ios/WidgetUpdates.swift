import Foundation
import WidgetKit

extension WidgetSnapshot {
    init(library: Library, nextDay: Date) {
        // Parent counts already include their children and respect the deck limits.
        self.init(dayStart: library.days.last?.date ?? nextDay, nextDay: nextDay,
                  newCards: library.decks.reduce(0) { $0 + $1.newCount },
                  learning: library.decks.reduce(0) { $0 + $1.learnCount },
                  review: library.decks.reduce(0) { $0 + $1.reviewCount },
                  answers: library.days.map(\.count), studySeconds: library.days.last?.seconds ?? 0,
                  forecast: library.forecast)
    }
}

extension Collection {
    // Library reads normally supply the snapshot for free. Coalesce changes while
    // studying or editing elsewhere and flush pending work on backgrounding.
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
        guard widgetRefresh != nil || lastSnapshot?.isCurrent(at: .now) == false else { return }
        _ = try? library()
    }

    func publishWidgets(_ library: Library, nextDay: Date) {
        guard let widgetFile else { return }
        widgetRefresh?.cancel()
        widgetRefresh = nil
        let snapshot = WidgetSnapshot(library: library, nextDay: nextDay)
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
}
