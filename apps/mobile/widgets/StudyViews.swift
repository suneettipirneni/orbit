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
            let center = CGPoint(x: 12, y: 12)
            let radius: CGFloat = 10
            for offset in [0.0, 180.0] {
                let start = Angle.degrees(offset - 33.48)
                // Start a new subpath so SwiftUI doesn't join the arcs across the lower-left circle.
                path.move(to: CGPoint(x: center.x + radius * cos(start.radians),
                                      y: center.y + radius * sin(start.radians)))
                path.addArc(center: center, radius: radius, startAngle: start,
                            endAngle: .degrees(offset + 99.98), clockwise: false)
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
    var detail: String? = nil

    var body: some View {
        HStack(spacing: 6) {
            Text(title).font(.headline)
            Spacer(minLength: 0)
            if let detail {
                Text(detail)
                    .font(.system(.subheadline, design: .rounded, weight: .medium))
                    .monospacedDigit()
                    .lineLimit(1).minimumScaleFactor(0.65)
                    .padding(.trailing, 6)
                    .contentTransition(.numericText())
            }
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
                phases
                let time = Duration.seconds(data.studySeconds)
                metric("Study time", time.formatted(.units(allowed: [.hours, .minutes, .seconds],
                                                         width: .narrow, maximumUnitCount: 2)))
            } else if !small {
                VStack(spacing: 6) { phases }
            }
        }
    }

    @ViewBuilder private var phases: some View {
        // Use lighter versions of the app's phase colors on Orbit blue.
        metric("New", data.newCards.formatted(), tint: Color(red: 0.55, green: 0.88, blue: 1))
        metric("Learning", data.learning.formatted(), tint: Color(red: 1, green: 0.8, blue: 0.5))
        metric("Review", data.review.formatted(), tint: Color(red: 0.56, green: 0.96, blue: 0.77))
    }

    private func metric(_ label: String, _ value: String, tint: Color? = nil) -> some View {
        let layout = wide ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 4))
        return layout {
            HStack(spacing: 6) {
                if let tint {
                    Circle().fill(tint).frame(width: 7, height: 7)
                } else {
                    Image(systemName: "clock").accessibilityHidden(true)
                }
                Text(label)
            }
            .font(.footnote.weight(.medium))
            if !wide { Spacer(minLength: 0) }
            Text(value)
                .font(.system(wide ? .title : .subheadline, design: .rounded, weight: .semibold))
                .monospacedDigit()
                .layoutPriority(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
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
