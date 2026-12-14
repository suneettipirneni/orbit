import ActivityKit
import SwiftUI
import WidgetKit

struct ReviewLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ReviewAttributes.self) { context in
            ReviewBanner(state: context.state, stale: context.isStale)
                .activityBackgroundTint(.orbitBlue)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text("Review session").font(.subheadline.bold())
                        .lineLimit(1).minimumScaleFactor(0.75)
                        .padding(.leading, 10)
                        .padding(.top, 3)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    OrbitMark(size: 22)
                        .padding(.trailing, 10)
                        .padding(.top, 3)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    ReviewProgress(state: context.state, stale: context.isStale)
                        .padding(.horizontal, 10)
                }
            } compactLeading: {
                OrbitMark(size: 21)
            } compactTrailing: {
                if context.isStale {
                    Image(systemName: "pause.fill")
                } else {
                    Text("\(context.state.remaining)").monospacedDigit().minimumScaleFactor(0.6)
                        .accessibilityLabel("\(context.state.remaining) remaining")
                }
            } minimal: {
                OrbitMark(size: 20)
            }
            .keylineTint(.orbitBlue)
        }
    }
}

struct ReviewBanner: View {
    let state: ReviewAttributes.ContentState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            OrbitHeading(title: "Review session")
            ReviewProgress(state: state, stale: stale)
        }
        .padding()
        .foregroundStyle(.white)
    }
}

private struct ReviewProgress: View {
    let state: ReviewAttributes.ContentState
    let stale: Bool

    var body: some View {
        if stale {
            Text("Open Orbit to continue")
        } else {
            VStack(spacing: 8) {
                GeometryReader { proxy in
                    Capsule().fill(.white.opacity(0.28))
                        .overlay(alignment: .leading) {
                            Capsule().fill(.white).frame(width: proxy.size.width * state.progress)
                        }
                }.frame(height: 5).accessibilityHidden(true)
                HStack {
                    Text("\(state.reviewed) reviewed")
                    Spacer()
                    Text("\(state.remaining) remaining")
                }.font(.subheadline.monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
            }
        }
    }
}

#Preview("Review", as: .content, using: ReviewAttributes()) {
    ReviewLiveActivity()
} contentStates: {
    ReviewAttributes.ContentState(reviewed: 12, remaining: 20)
}
