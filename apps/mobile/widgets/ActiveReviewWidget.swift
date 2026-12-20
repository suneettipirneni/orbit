import AppIntents
import SwiftUI
import WidgetKit
import UIKit

struct ActiveReviewWidget: Widget {
    private var sizes: [WidgetFamily] {
        var sizes: [WidgetFamily] = [.systemLarge, .systemExtraLarge]
        if #available(iOS 27, *) { sizes.append(.systemExtraLargePortrait) }
        return sizes
    }

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: HomeReviewSnapshot.kind, provider: ReviewProvider()) { entry in
            ActiveReviewView(card: entry.card, queue: entry.queue)
                .containerBackground(Color.orbitBlue, for: .widget)
        }
        .configurationDisplayName("Active Review")
        .description("Reveal answers and rate cards from a review you started in Orbit.")
        .supportedFamilies(sizes)
    }
}

private struct ReviewEntry: TimelineEntry {
    let date: Date
    let card: HomeReviewSnapshot?
    var queue: WidgetSnapshot? = nil

    static func current(at date: Date) -> Self {
        let card = HomeReviewSnapshot.read(from: HomeReviewSnapshot.file, now: date)
        let queue = WidgetSnapshot.read(from: WidgetSnapshot.file)
        return Self(date: date, card: card, queue: queue?.isCurrent(at: date) == true ? queue : nil)
    }

    static let example = ReviewEntry(date: .now, card: HomeReviewSnapshot(
        nonce: "", expires: .now.addingTimeInterval(3600), reviewed: 8, remaining: 4,
        question: "Where is a planet fastest in its orbit?", answer: nil, intervals: []
    ))
}

private struct ReviewProvider: TimelineProvider {
    func placeholder(in context: Context) -> ReviewEntry { .example }

    func getSnapshot(in context: Context, completion: @escaping (ReviewEntry) -> Void) {
        completion(context.isPreview ? .example : .current(at: .now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ReviewEntry>) -> Void) {
        let current = ReviewEntry.current(at: .now)
        var entries = [current]
        if let card = current.card {
            let queue = current.queue.flatMap { $0.isCurrent(at: card.expires) ? $0 : nil }
            entries.append(ReviewEntry(date: card.expires, card: nil, queue: queue))
        }
        if let cutoff = current.queue?.nextDay, cutoff > (current.card?.expires ?? current.date) {
            entries.append(ReviewEntry(date: cutoff, card: nil))
        }
        completion(Timeline(entries: entries, policy: .never))
    }
}

struct ActiveReviewView: View {
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    @Environment(\.widgetRenderingMode) private var rendering
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let card: HomeReviewSnapshot?
    var queue: WidgetSnapshot? = nil

    var body: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width > 490
            let tall = geometry.size.height > 430
            let progress = card.flatMap { $0.remaining > 0 ? "\($0.reviewed) reviewed · \($0.remaining) left" : nil }
            VStack(alignment: .leading, spacing: 10) {
                OrbitHeading(title: "Review", detail: progress)
                ZStack {
                    if let card, card.remaining == 0 {
                        ReviewPrompt(state: .complete(card.reviewed), wide: wide, tall: tall)
                            .transition(.opacity)
                    } else if let card {
                        // Revealing the answer replaces the current face. Only
                        // advancing the review moves the whole card across.
                        ZStack {
                            face(card, wide: wide, tall: tall)
                                .id(card.nonce)
                                .transition(.opacity)
                        }
                        .id(card.reviewed)
                        .transition(reduceMotion ? .opacity : .push(from: .trailing))
                    } else {
                        ReviewPrompt(state: .idle(queue), wide: wide, tall: tall)
                            .transition(.opacity)
                    }
                }
                .clipped()
                .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: card?.nonce)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .foregroundStyle(showsBackground && rendering == .fullColor ? Color.white : .primary)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }
    }

    @ViewBuilder
    private func face(_ card: HomeReviewSnapshot, wide: Bool, tall: Bool) -> some View {
        if let question = card.question {
            ViewThatFits(in: .vertical) {
                study(card, question: question, wide: wide, tall: tall, size: .regular)
                // An uneven pair can fit across the full width even when
                // the longer side overflows its half of a landscape widget.
                if wide && card.answer != nil {
                    study(card, question: question, wide: false, tall: tall, size: .regular)
                }
                study(card, question: question, wide: wide, tall: tall, size: .compact)
                study(card, question: question, wide: wide, tall: tall, size: .small)
                study(card, question: question, wide: false, tall: tall, size: .dense)
                fallback(card, wide: wide, tall: tall)
            }
        } else {
            fallback(card, wide: wide, tall: tall)
        }
    }

    @ViewBuilder
    private func fallback(_ card: HomeReviewSnapshot, wide: Bool, tall: Bool) -> some View {
        if let face = card.image, let image = UIImage(data: face.data) {
            illustrated(card, face: face, image: image, spacious: wide || tall)
        } else if let text = card.answer ?? card.question {
            // A preview may truncate, so it must never offer grading.
            VStack(spacing: 8) {
                Text(verbatim: text)
                    .font(.footnote)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                    .privacySensitive()
                continueInOrbit
            }
        } else {
            ReviewPrompt(state: .fullCard, wide: wide, tall: tall)
        }
    }

    private enum ReadingSize { case regular, compact, small, dense }

    // Try the reading size first, then use all available space for longer
    // text. Never present a rating button beneath a truncated answer.
    private func study(_ card: HomeReviewSnapshot, question: String, wide: Bool,
                       tall: Bool, size: ReadingSize) -> some View {
        let compact = size != .regular
        let spacious = (tall || wide) && !compact
        let columns = wide && card.answer != nil
        let layout = columns ? AnyLayout(HStackLayout(alignment: .top, spacing: 24))
                             : AnyLayout(VStackLayout(alignment: .leading, spacing: compact ? 8 : 16))
        let largeFont: Font = spacious ? .largeTitle : .title2
        let readingFont: Font
        let answerFont: Font
        switch size {
        case .regular: (readingFont, answerFont) = (spacious ? .title2 : .body, largeFont)
        case .compact: (readingFont, answerFont) = (.subheadline, .body)
        case .small: (readingFont, answerFont) = (.footnote, .footnote)
        case .dense: (readingFont, answerFont) = (.system(size: 12), .system(size: 12))
        }
        return VStack(alignment: .leading, spacing: compact ? 4 : 8) {
            Spacer(minLength: 0)
            layout {
                Text(verbatim: question)
                    .font(card.answer == nil && !compact ? largeFont.weight(.semibold) : readingFont)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("Question, \(question)")
                if let answer = card.answer {
                    VStack(alignment: .leading, spacing: compact ? 5 : 10) {
                        if !columns { Rectangle().opacity(0.25).frame(height: 1) }
                        Text(verbatim: answer)
                            .font(answerFont.weight(.semibold))
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityLabel("Answer, \(answer)")
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .privacySensitive()
            Spacer(minLength: 0)
            actions(card, spacious: spacious)
        }
    }

    private func illustrated(_ card: HomeReviewSnapshot, face: HomeReviewSnapshot.RenderedFace,
                             image: UIImage, spacious: Bool) -> some View {
        VStack(spacing: 8) {
            Image(uiImage: image)
                .resizable()
                .widgetAccentedRenderingMode(.fullColor)
                .scaledToFit()
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .privacySensitive()
                .accessibilityLabel(Text(verbatim: face.label))
            if face.needsApp {
                continueInOrbit
            } else {
                actions(card, spacious: spacious)
            }
        }
    }

    private var continueInOrbit: some View {
        Label("Continue in Orbit", systemImage: "arrow.up.forward.app")
            .font(.headline)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(.white.opacity(0.18), in: Capsule())
            .layoutPriority(1)
    }

    private func reviewButton<Label: View>(_ nonce: String, _ action: String,
                                           @ViewBuilder label: () -> Label) -> some View {
        Group {
            if #available(iOS 27.0, *) {
                Button(intent: DirectReviewAction(nonce, action), label: label)
            } else {
                Button(intent: ReviewAction(nonce, action), label: label)
            }
        }
        .buttonStyle(.plain)
        .invalidatableContent()
    }

    @ViewBuilder
    private func actions(_ card: HomeReviewSnapshot, spacious: Bool) -> some View {
        if !card.revealed && card.answer == nil {
            reviewButton(card.nonce, "reveal") {
                Text("Show answer").font(.headline)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .background(.white.opacity(0.18), in: Capsule())
            }
        } else {
            HStack(spacing: 6) {
                rating("Again", "xmark.circle.fill", 0, card, spacious)
                rating("Hard", "exclamationmark.triangle.fill", 1, card, spacious)
                rating("Good", "checkmark.circle.fill", 2, card, spacious)
                rating("Easy", "star.fill", 3, card, spacious)
            }
        }
    }

    private func rating(_ label: String, _ symbol: String, _ index: Int,
                        _ card: HomeReviewSnapshot, _ spacious: Bool) -> some View {
        reviewButton(card.nonce, label.lowercased()) {
            VStack(spacing: 2) {
                HStack(spacing: 4) {
                    if spacious { Image(systemName: symbol).font(.caption).accessibilityHidden(true) }
                    Text(label).font(spacious ? .headline : .subheadline.bold())
                }
                if card.intervals.indices.contains(index) {
                    Text(card.intervals[index]).font(.caption).monospacedDigit()
                }
            }
            .lineLimit(1).minimumScaleFactor(0.65)
            .frame(maxWidth: .infinity, minHeight: spacious ? 58 : 48)
            .background(.white.opacity(0.18), in: RoundedRectangle(cornerRadius: 15))
        }
    }
}

// The widget's default tap resumes a live card. Only idle states link to a
// different screen, so a full-size card never starts a second review.
private struct ReviewPrompt: View {
    @Environment(\.showsWidgetContainerBackground) private var showsBackground
    @Environment(\.widgetRenderingMode) private var rendering
    enum State {
        case fullCard
        case complete(Int)
        case idle(WidgetSnapshot?)
    }

    let state: State
    let wide, tall: Bool

    var body: some View {
        switch state {
        case .fullCard:
            message("View the full card", "Open Orbit to continue this review.",
                    icon: "rectangle.stack", action: "Continue in Orbit")
        case .complete(let reviewed):
            message("Review complete", reviewed == 1 ? "1 card reviewed." : "\(reviewed) cards reviewed.",
                    icon: "checkmark", action: "View activity", url: URL(string: "orbit:///statistics?view=activity"))
        case .idle(let queue?) where queue.available == 0 && queue.reviewed > 0:
            message("All caught up", "\(queue.reviewed) reviewed today. See what’s coming up next.",
                    icon: "checkmark", action: "View forecast", url: URL(string: "orbit:///statistics?view=forecast"))
        case .idle(let queue):
            let count = queue?.available ?? 0
            let title = count == 0 ? "Ready when you are" : (count == 1 ? "1 card ready" : "\(count) cards ready")
            message(title, "Start a review in Orbit, then continue here.",
                    icon: "play.fill", action: "Choose a deck", url: URL(string: "orbit:///library"))
        }
    }

    private func message(_ title: String, _ subtitle: String, icon: String, action: String,
                         url: URL? = nil) -> some View {
        let layout = wide ? AnyLayout(HStackLayout(spacing: 32)) : AnyLayout(VStackLayout(spacing: tall ? 24 : 14))
        return VStack(spacing: 12) {
            Spacer(minLength: 0)
            layout {
                ViewThatFits(in: .vertical) {
                    illustration(icon)
                    Color.clear.frame(height: 0)
                }
                VStack(alignment: wide ? .leading : .center, spacing: 5) {
                    Text(title).font(.system(tall || wide ? .title : .title2, design: .rounded, weight: .semibold))
                    Text(subtitle).font(.subheadline).opacity(0.9)
                }
                .multilineTextAlignment(wide ? .leading : .center)
                .fixedSize(horizontal: false, vertical: true)
                .layoutPriority(1)
            }
            Spacer(minLength: 0)
            let label = HStack(spacing: 6) {
                Text(action)
                Image(systemName: "chevron.right").font(.caption.bold()).accessibilityHidden(true)
            }
            .font(.headline)
            .lineLimit(1).minimumScaleFactor(0.7)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(.white.opacity(0.18), in: Capsule())
            if let url {
                Link(destination: url) { label }
            } else {
                label
            }
        }
    }

    private func illustration(_ icon: String) -> some View {
        let size: CGFloat = tall || wide ? 92 : 62
        return ZStack {
            ForEach([-1, 1], id: \.self) { direction in
                RoundedRectangle(cornerRadius: size * 0.18)
                    .fill(.white.opacity(0.15))
                    .rotationEffect(.degrees(Double(direction) * 15))
                    .offset(x: CGFloat(direction) * size * 0.34, y: 3)
            }
            RoundedRectangle(cornerRadius: size * 0.18)
                .fill(.white.opacity(0.22))
                .stroke(.white.opacity(0.55), lineWidth: 1)
                .background(showsBackground && rendering == .fullColor ? Color.orbitBlue : .clear,
                            in: RoundedRectangle(cornerRadius: size * 0.18))
            Image(systemName: icon).font(.system(size: size * 0.38, weight: .semibold))
        }
        .frame(width: size * 0.78, height: size)
        .padding(.horizontal, size * 0.48).padding(.vertical, 6)
        .accessibilityHidden(true)
    }
}
