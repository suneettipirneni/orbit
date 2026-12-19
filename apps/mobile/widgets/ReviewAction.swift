import AppIntents
#if !ORBIT_WIDGET_EXTENSION
internal import OrbitAnki
#endif

// Older systems need LiveActivityIntent to wake the app that owns the
// collection. Keep this identifier for buttons on already archived timelines.
struct ReviewAction: LiveActivityIntent {
    static var title: LocalizedStringResource = "Continue Review"
    static var isDiscoverable: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }

    @Parameter(title: "Presentation") var nonce: String
    @Parameter(title: "Action") var action: String

    init() {}
    init(_ nonce: String, _ action: String) {
        self.nonce = nonce
        self.action = action
    }

    func perform() async throws -> some IntentResult {
        #if !ORBIT_WIDGET_EXTENSION
        await HomeReview.perform(nonce: nonce, action: action)
        #endif
        return .result()
    }
}

// A Home Screen tap doesn't start a Live Activity. Request the host directly
// so Shortcuts doesn't wait for a SessionKit assertion after each action.
@available(iOS 27.0, *)
struct DirectReviewAction: AppIntent {
    static var allowedExecutionTargets: IntentExecutionTargets { .main }
    static var title: LocalizedStringResource = "Continue Review"
    static var isDiscoverable: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }

    @Parameter(title: "Presentation") var nonce: String
    @Parameter(title: "Action") var action: String

    init() {}
    init(_ nonce: String, _ action: String) {
        self.nonce = nonce
        self.action = action
    }

    func perform() async throws -> some IntentResult {
        #if !ORBIT_WIDGET_EXTENSION
        await HomeReview.perform(nonce: nonce, action: action)
        #endif
        return .result()
    }
}
