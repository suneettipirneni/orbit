import SwiftUI

struct RemoteView: View {
    let phone: PhoneSession

    var body: some View {
        List {
            NavigationLink {
                RemoteButtons(frame: phone.frame) { press in Task { await phone.press(press) } } fallback: {
                    Text("Start a review on iPhone.")
                    Button("Refresh") { Task { await phone.readReview() } }
                }
                .navigationTitle("iPhone")
                .task { await phone.readReview() }
            } label: {
                Label("iPhone", systemImage: "iphone")
            }
            NavigationLink {
                NearbyView()
            } label: {
                Label("iPad", systemImage: "ipad")
            }
        }
        .containerBackground(Color.purple.gradient, for: .navigation)
        .navigationTitle("Remote")
    }
}

private struct NearbyView: View {
    @State private var nearby = NearbyRemote()

    var body: some View {
        RemoteButtons(frame: nearby.frame, press: nearby.press) {
            Text(nearby.message).font(.headline)
            Text("Tap the watch in the iPad review toolbar.").font(.footnote).foregroundStyle(.secondary)
            Button("Retry") { nearby.start() }
        }
        .navigationTitle("iPad")
        .onAppear { nearby.start() }
        .onDisappear { nearby.stop() }
    }
}

private struct RemoteButtons<Fallback: View>: View {
    let frame: RemoteFrame?
    let press: (RemoteFrame) -> Void
    @ViewBuilder var fallback: () -> Fallback

    var body: some View {
        ScrollView {
            if let frame {
                switch frame.action {
                case .question:
                    Button {
                        press(RemoteFrame(id: frame.id, action: .reveal))
                    } label: {
                        VStack(spacing: 8) {
                            Image(systemName: "rectangle.on.rectangle").font(.title2)
                            Text("Show answer").font(.headline)
                        }
                        .frame(maxWidth: .infinity, minHeight: 90)
                    }
                    .buttonStyle(.glassProminent)
                    .tint(.white)
                    .foregroundStyle(.black)
                    .handGestureShortcut(.primaryAction)
                case .answer:
                    RatingButtons(intervals: nil) { press(RemoteFrame(id: frame.id, action: .init($0))) }
                default:
                    ProgressView("Updating")
                }
            } else {
                VStack(spacing: 8) { fallback() }.multilineTextAlignment(.center)
            }
        }
        .containerBackground(Color.purple.gradient, for: .navigation)
        .navigationBarTitleDisplayMode(.inline)
        .sensoryFeedback(.selection, trigger: frame?.action)
    }
}

struct RatingButtons: View {
    let intervals: [String]?
    let rate: (WatchRating) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6),
                                 count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 6) {
            ForEach(WatchRating.allCases.indices, id: \.self) { index in
                let rating = WatchRating.allCases[index]
                Button { rate(rating) } label: {
                    VStack(spacing: 1) {
                        Text(rating.rawValue.capitalized).font(.body.bold())
                        if let intervals, intervals.indices.contains(index) {
                            Text(intervals[index]).font(.caption2)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: intervals == nil ? 52 : 40)
                }
                .buttonStyle(.bordered)
                .tint(rating.color)
            }
        }
    }
}

private extension WatchRating {
    var color: Color {
        switch self {
        case .again: .orbitRose
        case .hard: .orbitGold
        case .good: .orbitBlue
        case .easy: .orbitMint
        }
    }
}

#Preview("Remote") { RatingButtons(intervals: nil) { _ in } }
