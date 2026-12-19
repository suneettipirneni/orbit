import AppIntents
#if !ORBIT_WIDGET_EXTENSION
import OrbitAnki
#endif

// LiveActivityIntent runs in Orbit, including when the review screen is
// suspended. Only the host links the module that owns the collection.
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
