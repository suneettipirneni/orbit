import SwiftUI
import WidgetKit

@main
struct OrbitWidgets: WidgetBundle {
    var body: some Widget {
        QueueWidget()
        ActiveReviewWidget()
        ActivityWidget()
        ForecastWidget()
        OverviewWidget()
        ShortcutsWidget()
        ReviewLiveActivity()
    }
}

enum StudyKind: String {
    case queue, activity, forecast, overview, shortcuts

    var url: URL {
        switch self {
        case .activity: URL(string: "orbit:///statistics?view=activity")!
        case .forecast: URL(string: "orbit:///statistics?view=forecast")!
        default: URL(string: "orbit:///")!
        }
    }

    var configuration: some WidgetConfiguration {
        StaticConfiguration(kind: "Orbit.\(rawValue)", provider: StudyProvider(kind: self)) { entry in
            StudyView(kind: self, snapshot: entry.snapshot)
                .widgetURL(url)
                .containerBackground(Color.orbitBlue, for: .widget)
        }
    }
}

struct QueueWidget: Widget {
    var body: some WidgetConfiguration {
        StudyKind.queue.configuration
            .configurationDisplayName("Study Queue")
            .description("See how many cards are ready to study.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct ActivityWidget: Widget {
    var body: some WidgetConfiguration {
        StudyKind.activity.configuration
            .configurationDisplayName("Review Activity")
            .description("Follow your answers over the last seven days.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
    }
}

struct ForecastWidget: Widget {
    var body: some WidgetConfiguration {
        StudyKind.forecast.configuration
            .configurationDisplayName("Upcoming Reviews")
            .description("Plan around the next seven days of scheduled reviews.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
    }
}

struct OverviewWidget: Widget {
    var body: some WidgetConfiguration {
        StudyKind.overview.configuration
            .configurationDisplayName("Study Overview")
            .description("See today's queue, recent activity and upcoming reviews.")
            .supportedFamilies([.systemLarge, .systemExtraLarge])
    }
}

struct ShortcutsWidget: Widget {
    var body: some WidgetConfiguration {
        StudyKind.shortcuts.configuration
            .configurationDisplayName("Quick Actions")
            .description("Open your decks, add a note, browse cards or view statistics.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct StudyEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot?

    static let example = StudyEntry(date: .now, snapshot: WidgetSnapshot(
        dayStart: .now, nextDay: .now.addingTimeInterval(86400),
        newCards: 8, learning: 3, review: 13, answers: [16, 22, 0, 32, 15, 26, 18],
        studySeconds: 726, forecast: [13, 18, 7, 10, 24, 12, 8]
    ))
}

private struct StudyProvider: TimelineProvider {
    let kind: StudyKind

    func placeholder(in context: Context) -> StudyEntry { .example }

    func getSnapshot(in context: Context, completion: @escaping (StudyEntry) -> Void) {
        completion(context.isPreview ? .example : entry(at: .now))
    }

    private func entry(at date: Date) -> StudyEntry {
        guard kind != .shortcuts, let data = WidgetSnapshot.read(from: WidgetSnapshot.file),
              data.isCurrent(at: date) else { return StudyEntry(date: date, snapshot: nil) }
        return StudyEntry(date: date, snapshot: data)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<StudyEntry>) -> Void) {
        let current = entry(at: .now)
        var entries = [current]
        if let cutoff = current.snapshot?.nextDay {
            // Only the app can run the scheduler for the next study day.
            entries.append(StudyEntry(date: cutoff, snapshot: nil))
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

#Preview("Queue", as: .systemSmall) {
    QueueWidget()
} timeline: {
    StudyEntry.example
    StudyEntry(date: .now, snapshot: nil)
}

#Preview("Overview", as: .systemLarge) {
    OverviewWidget()
} timeline: {
    StudyEntry.example
}
