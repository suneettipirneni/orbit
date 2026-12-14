import SwiftUI

// The simulator test bundle needs an application identity for Keychain.
// This shell never opens the user's app or its collection.
@main
struct PairingTestHost: App {
    var body: some Scene {
        WindowGroup { Text("Orbit pairing tests") }
    }
}
