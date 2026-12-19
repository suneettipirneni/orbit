import Charts
import SwiftUI

extension Color {
    static let orbitBlue = Color(red: 0.35, green: 0.70, blue: 1)
    static let orbitGold = Color(red: 1, green: 0.74, blue: 0.33)
    static let orbitMint = Color(red: 0.26, green: 0.91, blue: 0.69)
    static let orbitRose = Color(red: 1, green: 0.53, blue: 0.56)
}

struct TodayView: View {
    let phone: PhoneSession

    var body: some View {
        Group {
            if let today = phone.today, today.nextDay > .now {
                TabView {
                    VStack(spacing: 8) {
                        QueueSummary(today: today)
                            .frame(maxHeight: .infinity)
                        primaryAction(today)
                    }
                    .containerBackground(Color.blue.gradient, for: .tabView)
                    details(today)
                        .containerBackground(Color.indigo.gradient, for: .tabView)
                }
                .tabViewStyle(.verticalPage)
            } else if phone.offline {
                VStack(spacing: 8) {
                    ScrollView {
                        Text("Open Orbit on your nearby iPhone to connect.")
                            .font(.footnote)
                            .multilineTextAlignment(.center)
                            .frame(maxWidth: .infinity)
                    }
                    .defaultScrollAnchor(.center, for: .alignment)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    refresh
                }
            } else {
                ProgressView("Connecting")
            }
        }
        .containerBackground(Color.blue.gradient, for: .navigation)
        .navigationTitle("Today")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                NavigationLink { RemoteView(phone: phone) } label: {
                    Image(systemName: "ipad.and.iphone")
                }
                .accessibilityLabel("Remote")
            }
        }
    }

    @ViewBuilder private func primaryAction(_ today: WatchToday) -> some View {
        if phone.offline {
            refresh
        } else if phone.frame != nil {
            NavigationLink {
                if let frame = phone.frame {
                    MirroredReview(phone: phone, frame: frame)
                } else {
                    ContentUnavailableView("Review ended", systemImage: "checkmark.circle")
                }
            } label: {
                Text("Join review").frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .tint(.white)
            .foregroundStyle(.black)
        } else if let library = phone.library, !phone.decks.isEmpty {
            NavigationLink {
                DeckList(phone: phone, decks: phone.decks, library: library)
            } label: {
                Text("Study").frame(maxWidth: .infinity)
            }
            .buttonStyle(.glassProminent)
            .tint(.white)
            .foregroundStyle(.black)
        } else if today.available == 0 {
            Text("All caught up").foregroundStyle(Color.orbitMint)
        } else {
            refresh
        }
    }

    private var refresh: some View {
        Button(phone.offline ? "Reconnect" : "Refresh", systemImage: "arrow.clockwise") {
            Task { await phone.activate() }
        }
    }

    private func details(_ today: WatchToday) -> some View {
        ScrollView {
            VStack(spacing: 6) {
                metric("New", today.newCards.formatted(), .orbitBlue)
                metric("Learning", today.learning.formatted(), .orbitGold)
                metric("Review", today.review.formatted(), .orbitMint)
                Divider()
                metric("Answers", today.answers.formatted())
                metric("Study time", Duration.seconds(today.studySeconds).formatted(.units(
                    allowed: [.hours, .minutes, .seconds], width: .narrow, maximumUnitCount: 2
                )))
                if phone.offline {
                    Text("Updated \(today.updated, style: .time)").font(.caption2)
                }
                refresh
            }
            .font(.footnote)
            .padding(.horizontal, 14)
        }
    }

    private func metric(_ title: String, _ value: String, _ color: Color = .white) -> some View {
        LabeledContent {
            Text(value).bold().monospacedDigit().foregroundStyle(color)
        } label: {
            Text(title)
        }
    }
}

struct QueueSummary: View {
    let today: WatchToday

    private struct Phase: Identifiable {
        let id: String
        let count: Int
        let color: Color
    }

    var body: some View {
        let phases = [
            Phase(id: "New", count: today.newCards, color: .orbitBlue),
            Phase(id: "Learning", count: today.learning, color: .orbitGold),
            Phase(id: "Review", count: today.review, color: .orbitMint),
        ]
        // Queue composition, independent of the number of answers today.
        ZStack {
            Circle().strokeBorder(.quaternary, lineWidth: 8)
            Chart(phases.filter { $0.count > 0 }) { phase in
                SectorMark(angle: .value("Cards", phase.count), innerRadius: .ratio(0.78),
                           angularInset: 1)
                    .foregroundStyle(phase.color)
                    .cornerRadius(3)
            }
            GeometryReader { proxy in
                let size = min(proxy.size.width, proxy.size.height)
                Text(today.available.formatted())
                    .font(.system(size: size * 0.34, weight: .semibold, design: .rounded))
                    .lineLimit(1)
                    .minimumScaleFactor(0.42)
                    .frame(width: size * 0.6, height: size)
                    .position(x: proxy.size.width / 2, y: proxy.size.height / 2)
                    .contentTransition(.numericText())
            }
        }
        .aspectRatio(1, contentMode: .fit)
        .frame(maxWidth: 124, maxHeight: 124)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(today.available) cards ready")
    }
}

private struct DeckList: View {
    let phone: PhoneSession
    let decks: [WatchDeck]
    let library: UUID

    var body: some View {
        List(decks) { deck in
            NavigationLink {
                ReviewView(phone: phone, deck: deck, library: library)
            } label: {
                VStack(alignment: .leading) {
                    Text(deck.name).font(.headline)
                    Text("\(deck.available) available").foregroundStyle(Color.orbitBlue).font(.caption)
                }
            }
        }
        .containerBackground(Color.indigo.gradient, for: .navigation)
        .navigationTitle("Decks")
        .privacySensitive()
    }
}

#Preview("Today") {
    QueueSummary(today: WatchToday(updated: .now, nextDay: .distantFuture, newCards: 8,
                                   learning: 3, review: 16, answers: 12, studySeconds: 240))
}
