import SwiftUI
import WatchKit

struct ReviewView: View {
    let phone: PhoneSession
    let deck: WatchDeck
    let library: UUID
    @Environment(\.dismiss) private var dismiss
    @State private var page: WatchReply?
    @State private var saved = 0
    @State private var grading = false

    var body: some View {
        Group {
            if let frame = phone.frame {
                MirroredReview(phone: phone, frame: frame)
                    .onAppear { page = .changed }
            } else {
                localReview
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .privacySensitive()
        .sensoryFeedback(.success, trigger: saved)
        .onDisappear { Task { await phone.refresh() } }
    }

    @ViewBuilder private var localReview: some View {
        switch page {
        case .card(let card):
            ReadingCard(phone: phone, card: card, grading: grading) { rating in
                guard !grading else { return }
                grading = true
                Task {
                    let reply = await phone.request(.grade(token: card.id, rating: rating))
                    if case .saved = reply {
                        saved += 1
                        page = nil
                    } else {
                        page = reply
                    }
                    grading = false
                }
            }
            .id(card.id)
        case .finished:
            status("checkmark.circle.fill", "All caught up", "\(saved) answered this session")
        case .usePhone:
            status("iphone", "Continue on iPhone", "This card needs a larger display or media. It hasn’t been graded.")
        case .mirror:
            ProgressView("Joining").task {
                await phone.readReview()
                page = .changed
            }
        case .changed:
            status("arrow.clockwise", "Queue changed", "Reopen the deck for the latest cards.")
        case nil:
            ProgressView("Getting card")
                .navigationTitle(deck.name)
                .task { page = await phone.request(.start(deck: deck.id, library: library)) }
        default:
            status("iphone.slash", "Check iPhone", "Couldn’t confirm the queue. Reopen the deck to check your progress.")
        }
    }

    private func status(_ symbol: String, _ title: String, _ detail: String) -> some View {
        ScrollView {
            VStack(spacing: 8) {
                Image(systemName: symbol).font(.title).foregroundStyle(Color.orbitMint)
                Text(title).font(.headline)
                Text(detail).font(.footnote).foregroundStyle(.secondary)
                Button("Done") { dismiss() }
            }
            .multilineTextAlignment(.center)
        }
        .containerBackground(Color.green.gradient, for: .navigation)
        .navigationTitle(deck.name)
    }
}

private struct ReadingCard: View {
    let phone: PhoneSession
    let card: WatchCard
    let grading: Bool
    let rate: (WatchRating) -> Void
    var mirrored: Bool?
    var show: (() -> Void)?
    @State private var localReveal = false
    @State private var snapshot: (answer: Bool, image: UIImage, label: String)?
    @State private var failedSide: Bool?
    @State private var attempt = 0
    private var revealed: Bool { mirrored ?? localReveal }
    @Environment(\.isLuminanceReduced) private var dimmed

    var body: some View {
        GeometryReader { viewport in
            ScrollView {
                // Fill short screens, but let long questions use the entire
                // viewport before the final action scrolls into view.
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    content
                    Spacer(minLength: 0)
                    if !revealed && !dimmed && (!card.formatted || snapshot?.answer == false) {
                        Button("Show answer") {
                            if let show { show() } else { localReveal = true }
                        }
                        .buttonStyle(.glassProminent)
                        .tint(.white)
                        .foregroundStyle(.black)
                        .handGestureShortcut(.primaryAction)
                        .padding(.top, 8)
                    }
                }
                .frame(maxWidth: .infinity, minHeight: viewport.size.height)
                .multilineTextAlignment(.center)
            }
            .frame(width: viewport.size.width)
        }
        .containerBackground((revealed ? Color.teal : Color.indigo).gradient, for: .navigation)
        .navigationTitle(dimmed ? "" : "\(card.remaining.formatted()) left")
        .navigationBarTitleDisplayMode(.inline)
        .id(revealed)
        .sensoryFeedback(.selection, trigger: revealed)
    }

    @ViewBuilder private var content: some View {
        if dimmed {
            Image(systemName: "rectangle.stack").accessibilityLabel("Card hidden")
        } else if card.formatted {
            if let snapshot, snapshot.answer == revealed {
                VStack(spacing: 8) {
                    Image(uiImage: snapshot.image)
                        .resizable()
                        .scaledToFit()
                        .accessibilityLabel(snapshot.label.isEmpty ? "Card image" : snapshot.label)
                    if revealed { ratings }
                }
            } else if failedSide == revealed {
                Text("Couldn’t load this card. Try again or continue on iPhone.")
                    .font(.footnote)
                Button("Retry") {
                    failedSide = nil
                    attempt += 1
                }
            } else {
                ProgressView("Loading card")
                    .task(id: attempt) { await loadFace(answer: revealed) }
            }
        } else if revealed {
            VStack(spacing: 6) {
                Text(card.answer).font(.headline)
                ratings
                if !grading {
                    Text(card.question).font(.footnote).foregroundStyle(.secondary)
                        .padding(.top, 12)
                }
            }
        } else {
            Text(card.question).font(.headline)
                .padding(.horizontal, 5)
                .padding(.bottom, 4)
        }
    }

    @ViewBuilder private var ratings: some View {
        if grading {
            ProgressView("Saving")
        } else {
            RatingButtons(intervals: card.intervals, rate: rate)
        }
    }

    private func loadFace(answer: Bool) async {
        let width = Int(WKInterfaceDevice.current().screenBounds.width) - 16
        let face = WatchFace(token: card.id, answer: answer, width: width)
        var bytes = Data()
        var label = ""
        while !Task.isCancelled {
            let reply = await phone.request(.face(face, offset: bytes.count))
            guard !Task.isCancelled else { return }
            guard case let .fragment(chunk, last, text) = reply, !chunk.isEmpty,
                  bytes.count + chunk.count <= WatchFace.byteLimit else { break }
            if bytes.isEmpty { label = text }
            bytes.append(chunk)
            if last {
                guard let image = UIImage(data: bytes) else { break }
                snapshot = (answer, image, label)
                return
            }
        }
        if !Task.isCancelled { failedSide = answer }
    }
}

struct MirroredReview: View {
    let phone: PhoneSession
    let frame: RemoteFrame

    var body: some View {
        ZStack { content }
            .navigationBarTitleDisplayMode(.inline)
            .onAppear { phone.setReading(true) }
            .onDisappear { phone.setReading(false) }
    }

    @ViewBuilder private var content: some View {
        if frame.action == .idle {
            ProgressView("Updating")
        } else if let card = phone.mirroredCard {
            ReadingCard(phone: phone, card: card, grading: false, rate: { send(.init($0)) },
                        mirrored: frame.action == .answer, show: { send(.reveal) })
                .id(card.id)
                .privacySensitive()
        } else {
            ScrollView {
                Text("View this card on iPhone.").multilineTextAlignment(.center)
                NavigationLink("Remote") { RemoteView(phone: phone) }
            }
        }
    }

    private func send(_ action: RemoteFrame.Action) {
        Task { await phone.press(RemoteFrame(id: frame.id, action: action)) }
    }
}

#Preview("Question") {
    ReadingCard(phone: PhoneSession(), card: WatchCard(id: "sample", question: "Which planet has the shortest day?",
                                answer: "Jupiter", remaining: 6, intervals: ["1m", "6m", "10m", "4d"]),
                grading: false) { _ in }
}
