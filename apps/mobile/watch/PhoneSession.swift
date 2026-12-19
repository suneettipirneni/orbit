import Foundation
import Observation
import WatchConnectivity

@MainActor @Observable
final class PhoneSession: NSObject, WCSessionDelegate {
    private(set) var today: WatchToday?
    private(set) var decks: [WatchDeck] = []
    private(set) var library: UUID?
    private(set) var frame: RemoteFrame?
    private(set) var mirroredCard: WatchCard?
    private var reading = false
    private var timeout: Task<Void, Never>?
    private var readNumber = 0
    private(set) var refreshing = false
    private(set) var offline = false

    func activate() async {
        // An unpaired simulator or a missing companion may never call
        // activationDidComplete. Keep both Retry and iPad Remote available.
        timeout?.cancel()
        timeout = Task {
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled else { return }
            offline = true
        }
        let session = WCSession.default
        if session.activationState == .activated {
            await refresh()
        } else {
            session.delegate = self
            session.activate()
        }
    }

    func refresh() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false; timeout?.cancel() }
        await readReview()
        guard case let .today(summary, roots, id) = await request(.today) else {
            offline = true
            decks = []
            library = nil
            return
        }
        offline = false
        today = summary
        decks = roots
        library = id
    }

    func setReading(_ enabled: Bool) {
        reading = enabled
        if !enabled { mirroredCard = nil }
        Task { await readReview() }
    }

    func readReview() async {
        readNumber += 1
        let current = readNumber
        let reply = await request(.current(includeCard: reading))
        guard current == readNumber else { return }
        if case .mirror(let state, let card) = reply {
            frame = state
            mirroredCard = reading ? card : nil
        } else {
            frame = nil
            mirroredCard = nil
        }
    }

    func press(_ press: RemoteFrame) async {
        guard frame?.accepts(press) == true else { return }
        frame = RemoteFrame(id: press.id, action: .idle)
        let reply = await request(.press(press))
        // An accepted press is not yet a committed grade. A fresh update
        // normally arrives first. Re-read once if that push was missed.
        if case .accepted = reply { try? await Task.sleep(for: .seconds(1)) }
        if frame?.action == .idle { await readReview() }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        if message["reviewChanged"] as? Bool == true { Task { await readReview() } }
    }

    // Never enqueue ratings for later delivery. The phone must confirm
    // that this exact presentation is still at the head of the queue.
    func request(_ request: WatchRequest) async -> WatchReply {
        let session = WCSession.default
        guard session.activationState == .activated, session.isReachable,
              let data = try? JSONEncoder().encode(request) else { return .unavailable }
        return await withCheckedContinuation { continuation in
            session.sendMessageData(data) { data in
                let result = try? JSONDecoder().decode(WatchReply.self, from: data)
                continuation.resume(returning: result ?? .unavailable)
            } errorHandler: { _ in
                continuation.resume(returning: .unavailable)
            }
        }
    }

    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState,
                             error: Error?) {
        if state == .activated { receive(session.receivedApplicationContext) }
        Task { await refresh() }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { await refresh() }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
        receive(context)
    }

    private nonisolated func receive(_ context: [String: Any]) {
        guard let data = context[WatchToday.contextKey] as? Data,
              let summary = try? JSONDecoder().decode(WatchToday.self, from: data) else { return }
        Task { @MainActor in
            guard summary.updated > (today?.updated ?? .distantPast) else { return }
            today = summary
            if !offline { await refresh() }
        }
    }
}
