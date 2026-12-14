import SwiftUI
import WidgetKit

extension Color {
    static let orbitBlue = Color(.sRGB, red: 0, green: 119 / 255, blue: 185 / 255)
}

// Lucide Orbit (ISC), using the same 24-unit geometry and stroke as Orbit's app icon.
struct OrbitMark: View {
    let size: CGFloat

    var body: some View {
        Path { path in
            for offset in [0.0, 180.0] {
                var arc = Path()
                arc.addArc(center: CGPoint(x: 12, y: 12), radius: 10,
                           startAngle: .degrees(offset - 33.48), endAngle: .degrees(offset + 99.98),
                           clockwise: false)
                path.addPath(arc)
            }
            path.addEllipse(in: CGRect(x: 9, y: 9, width: 6, height: 6))
            path.addEllipse(in: CGRect(x: 17, y: 3, width: 4, height: 4))
            path.addEllipse(in: CGRect(x: 3, y: 17, width: 4, height: 4))
        }
        .stroke(style: StrokeStyle(lineWidth: 1.7, lineCap: .round))
        .frame(width: 24, height: 24)
        .scaleEffect(size / 24)
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

struct OrbitHeading: View {
    let title: String

    var body: some View {
        HStack(spacing: 6) {
            Text(title).font(.headline)
            Spacer(minLength: 0)
            OrbitMark(size: 24)
        }
    }
}

struct StudyView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    @Environment(\.widgetRenderingMode) private var rendering
    let kind: StudyKind
    let snapshot: WidgetSnapshot?

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular, .accessoryInline, .accessoryRectangular:
                accessory
            default:
                home.foregroundStyle(showsBackground && rendering == .fullColor ? Color.white : .primary)
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }

    private var title: String {
        switch kind {
        case .activity: "Activity"
        case .forecast: "Forecast"
        case .shortcuts: "Orbit"
        default: "Today"
        }
    }

    private var home: some View {
        let small = family == .systemSmall
        let wide = family == .systemExtraLarge
        return VStack(alignment: .leading, spacing: 12) {
            OrbitHeading(title: title)
            if kind == .shortcuts {
                Shortcuts(small: small)
            } else if let snapshot {
                switch kind {
                case .queue:
                    QueueSummary(data: snapshot, small: small)
                case .overview:
                    QueueSummary(data: snapshot, small: false, overview: true, wide: wide)
                    Rectangle().opacity(0.25).frame(height: 1)
                    HStack(spacing: wide ? 32 : 20) {
                        forWeek(.activity, snapshot, wide: wide)
                        forWeek(.forecast, snapshot, wide: wide)
                    }
                default:
                    WeekSummary(kind: kind, data: snapshot, compact: small)
                }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Open Orbit").font(.headline)
                    Text("Refresh your study day").font(.subheadline).lineLimit(2)
                }.frame(maxHeight: .infinity, alignment: .bottom)
            }
        }
    }

    private func forWeek(_ kind: StudyKind, _ data: WidgetSnapshot, wide: Bool) -> some View {
        Link(destination: kind.url) {
            VStack(alignment: .leading, spacing: 8) {
                Text(kind == .activity ? "Activity" : "Forecast").font(.headline)
                WeekSummary(kind: kind, data: data, compact: !wide)
            }
        }
    }

    @ViewBuilder private var accessory: some View {
        if let snapshot {
            let value = kind == .forecast ? snapshot.forecast.reduce(0, +)
                : kind == .activity ? snapshot.reviewed : snapshot.available
            let label = kind == .forecast ? "Due in 7 days" : kind == .activity ? "Reviewed today" : "Ready to study"
            switch family {
            case .accessoryInline:
                Text(kind == .queue ? "\(value) ready to study" : "\(value) reviewed today")
            case .accessoryCircular:
                VStack(spacing: 3) {
                    OrbitMark(size: 19)
                    Text(value, format: .number).font(.headline)
                }.accessibilityElement(children: .ignore).accessibilityLabel("\(value) ready to study")
            default:
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(value, format: .number).font(.title2.bold())
                        Spacer(minLength: 2)
                        OrbitMark(size: 20)
                    }
                    Text(label).font(.caption)
                }
            }
        } else if family == .accessoryCircular {
            OrbitMark(size: 35).accessibilityElement().accessibilityLabel("Open Orbit")
        } else {
            Text("Open Orbit to refresh")
        }
    }
}

// Keep the primary count, label and time range on the same baselines as the
// user switches between widgets in a stack.
private struct StudyMetric: View {
    let count: Int
    let label, detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(count, format: .number)
                .font(.system(size: 38, weight: .semibold, design: .rounded))
            Text(label).font(.subheadline.weight(.semibold))
            Text(detail).font(.caption).padding(.top, 4)
        }
        .frame(maxHeight: .infinity, alignment: .center)
        .accessibilityElement(children: .combine)
    }
}

private struct QueueSummary: View {
    let data: WidgetSnapshot
    let small: Bool
    var overview = false
    var wide = false

    var body: some View {
        HStack(spacing: 20) {
            StudyMetric(count: data.available, label: data.available == 1 ? "Card ready" : "Cards ready",
                        detail: "\(data.reviewed.formatted()) reviewed")
                .frame(width: small || overview ? nil : 112, alignment: .leading)
                .frame(maxWidth: overview ? .infinity : nil, alignment: .leading)
            if wide {
                metric("New", data.newCards.formatted())
                metric("Learning", data.learning.formatted())
                metric("Review", data.review.formatted())
                let time = Duration.seconds(data.studySeconds)
                metric("Study time", time.formatted(.units(allowed: [.hours, .minutes, .seconds],
                                                         width: .narrow, maximumUnitCount: 2)))
            } else if !small {
                VStack(spacing: 0) {
                    row("New", data.newCards)
                    row("Learning", data.learning)
                    row("Review", data.review)
                }
            }
        }
    }

    private func metric(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value).font(.title2.bold().monospacedDigit())
            Text(label).font(.subheadline)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func row(_ title: String, _ count: Int) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title)
            Spacer(minLength: 4)
            Text(count, format: .number).fontWeight(.semibold).monospacedDigit()
        }
        .font(.subheadline)
        .frame(maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}

private struct WeekSummary: View {
    let kind: StudyKind
    let data: WidgetSnapshot
    let compact: Bool

    var body: some View {
        let history = kind == .activity
        let values = history ? data.answers : data.forecast
        let total = values.reduce(0, +)
        let noun = total == 1 ? "answer" : "answers"
        let bars = WeekBars(values: values, today: data.dayStart, todayIndex: history ? 6 : 0, compact: compact)
        if compact {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(total, format: .number).font(.system(size: 26, weight: .semibold, design: .rounded))
                    Text(history ? noun : "due").font(.caption.weight(.medium))
                }.layoutPriority(1)
                bars
            }
        } else {
            HStack(spacing: 20) {
                StudyMetric(count: total, label: history ? noun.capitalized : (total == 1 ? "Review due" : "Reviews due"),
                            detail: history ? "Last 7 days" : "Next 7 days")
                    .frame(width: 112, alignment: .leading)
                bars
            }
        }
    }
}

private struct WeekBars: View {
    let values: [Int]
    let today: Date
    let todayIndex: Int
    let compact: Bool

    var body: some View {
        let peak = max(1, values.max() ?? 0)
        HStack(alignment: .bottom, spacing: 3) {
            ForEach(values.indices, id: \.self) { i in
                let day = Calendar.current.date(byAdding: .day, value: i - todayIndex, to: today) ?? today
                let value = values[i]
                VStack(spacing: 4) {
                    if !compact {
                        Text(value, format: .number).font(.caption2.monospacedDigit())
                            .frame(minHeight: 20)
                    }
                    GeometryReader { proxy in
                        let height = proxy.size.height * CGFloat(value) / CGFloat(peak)
                        RoundedRectangle(cornerRadius: 3)
                            .frame(width: min(16, proxy.size.width * 0.76), height: max(2, height))
                            .opacity(i == todayIndex ? 1 : 0.55)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
                    }
                    Text(day, format: .dateTime.weekday(.narrow))
                        .font(.caption2.weight(i == todayIndex ? .bold : .regular))
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(day.formatted(.dateTime.weekday(.wide))), \(value)")
            }
        }
    }
}

private struct Shortcuts: View {
    let small: Bool
    var body: some View {
        Grid(horizontalSpacing: 8, verticalSpacing: 8) {
            GridRow {
                action("Decks", "rectangle.stack", StudyKind.queue.url)
                action("Add note", "plus", URL(string: "orbit:///editor")!)
                if !small { more }
            }
            if small { GridRow { more } }
        }
    }

    @ViewBuilder private var more: some View {
        action("Browse", "magnifyingglass", URL(string: "orbit:///browse")!)
        action("Statistics", "chart.bar.fill", StudyKind.activity.url)
    }

    private func action(_ title: String, _ icon: String, _ url: URL) -> some View {
        Link(destination: url) {
            VStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.title3.weight(.medium))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(.white.opacity(0.18), in: Capsule())
                    .frame(maxWidth: small ? .infinity : 48, maxHeight: small ? .infinity : 48)
                if !small { Text(title).font(.caption.weight(.medium)) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityLabel(title)
        }
    }
}
