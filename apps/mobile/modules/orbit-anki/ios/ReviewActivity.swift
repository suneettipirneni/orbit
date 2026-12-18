#if os(iOS)
import ActivityKit
import Foundation

@MainActor
enum ReviewActivity {
    private static var session: String?
    private static var activityID: String?

    // Sessions belong to the review screen and can't survive a cold launch.
    static func reset() {
        session = nil
        activityID = nil
        let previous = Set(Activity<ReviewAttributes>.activities.map(\.id))
        guard !previous.isEmpty else { return }
        Task.detached {
            for activity in Activity<ReviewAttributes>.activities where previous.contains(activity.id) {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
    }

    static func set(id: String, reviewed: Int, remaining: Int) {
        guard remaining > 0 else {
            if session == id { reset() }
            return
        }
        let state = ReviewAttributes.ContentState(reviewed: reviewed, remaining: remaining)
        let now = Date.now
        let content = ActivityContent(state: state, staleDate: now.addingTimeInterval(3600))
        if session != id {
            reset()
            session = id
            // A user who dismisses an activity shouldn't get another on the next grade.
            guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
            activityID = try? Activity.request(attributes: ReviewAttributes(), content: content).id
        } else if let activityID {
            Task.detached {
                let activity = Activity<ReviewAttributes>.activities.first { $0.id == activityID }
                await activity?.update(content, alertConfiguration: nil, timestamp: now)
            }
        }
    }
}
#endif
