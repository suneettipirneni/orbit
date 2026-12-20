import SwiftUI

@main
struct OrbitWatch: App {
    @State private var phone = PhoneSession()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            NavigationStack {
                TodayView(phone: phone)
            }
            .task { await phone.activate() }
            .onChange(of: phase) {
                if phase == .active { Task { await phone.activate() } }
            }
        }
    }
}
