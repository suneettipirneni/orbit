#if os(iOS)
import Foundation
import WatchConnectivity

// Retained by the Expo module alongside its one live Collection. Both devices
// use the same owner even when iOS wakes the phone in the background.
final class WatchCompanion: NSObject, WCSessionDelegate {
    private let collection: Collection

    init(collection: Collection) {
        self.collection = collection
        super.init()
    }

    func activate() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    @MainActor private lazy var nearby = NearbyRemoteHost()

    @MainActor func advertise(_ frame: RemoteFrame?, prompt: @escaping (String) -> Void) {
        nearby.prompt = prompt
        nearby.pressed = { [collection] press in
            Task { _ = await collection.watchReply(.press(press)) }
        }
        nearby.update(frame)
    }

    @MainActor func approve(_ id: String) { nearby.approve(id) }

    func notifyWatch() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        if session.activationState == .activated && session.isReachable {
            // Send only an invalidation. The watch requests the latest turn
            // so a delayed notification cannot restore an older presentation.
            session.sendMessage(["reviewChanged": true], replyHandler: nil)
        }
    }

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState,
                 error: Error?) {
        sessionWatchStateDidChange(session)
    }

    func sessionWatchStateDidChange(_ session: WCSession) {
        let enabled = session.activationState == .activated && session.isPaired && session.isWatchAppInstalled
        Task { [collection] in await collection.setWatchUpdates(enabled) }
    }

    func sessionDidBecomeInactive(_ session: WCSession) {
        Task { [collection] in await collection.setWatchUpdates(false) }
    }

    func sessionDidDeactivate(_ session: WCSession) { session.activate() }

    func session(_ session: WCSession, didReceiveMessageData data: Data,
                 replyHandler: @escaping (Data) -> Void) {
        // WatchConnectivity leaves the async reply block unannotated. Only
        // this task owns it after handoff and calls it exactly once.
        nonisolated(unsafe) let respond = replyHandler
        Task { [collection] in
            let reply: WatchReply
            if let request = try? JSONDecoder().decode(WatchRequest.self, from: data) {
                reply = await collection.watchReply(request)
            } else {
                reply = .unavailable
            }
            respond((try? reply.encoded()) ?? Data())
        }
    }
}

extension Collection {
    func setWatchUpdates(_ enabled: Bool) {
        if !enabled {
            watchToken = nil
            sendWatchToday = nil
            return
        }
        sendWatchToday = { today in
            let session = WCSession.default
            guard session.activationState == .activated,
                  let data = try? JSONEncoder().encode(today) else { return }
            try? session.updateApplicationContext([WatchToday.contextKey: data])
        }
        if let snapshot = try? widgetSnapshot() { sendWatchToday?(WatchToday(snapshot)) }
    }
}
#endif
