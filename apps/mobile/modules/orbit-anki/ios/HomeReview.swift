#if os(iOS)
import Foundation
import WidgetKit

// Only the running app owns a review. An intent after a cold launch must
// retire the old widget, never reopen a profile or reissue a stale ticket.
@MainActor
public enum HomeReview {
    private struct Session {
        let activity: String
        let session: String
        let deck: String
        let db: Collection
        let notify: ([String: Any]) -> Void
        let turn: HomeReviewTurn
        var snapshot: HomeReviewSnapshot
    }
    private static var active: Session?
    static var snapshot: HomeReviewSnapshot? { active?.snapshot }
    private static var installed = false
    private static var checkedActivity: String?
    private static var inFlight: String?

    static func reset() {
        active = nil
        installed = false
        checkedActivity = nil
        write(nil)
    }

    static func checkInstallation() {
        #if !SWIFT_PACKAGE
        guard let activity = active?.activity else { return }
        checkedActivity = activity
        WidgetCenter.shared.getCurrentConfigurations { result in
            guard let configurations = try? result.get() else { return }
            let enabled = configurations.contains { $0.kind == HomeReviewSnapshot.kind }
            Task { @MainActor in
                guard checkedActivity == activity, enabled != installed else { return }
                installed = enabled
                if enabled, let current = active { await publish(current) }
                else { write(nil) }
            }
        }
        #endif
    }

    static func update(activity: String, json: String?, db: Collection,
                       notify: @escaping ([String: Any]) -> Void) {
        struct Input: Decodable {
            let session, deck: String
            let reviewed: Int
            let revealed: Bool
            let turn: HomeReviewTurn
        }
        guard let json, let input = try? JSONDecoder().decode(Input.self, from: Data(json.utf8)) else {
            guard active?.activity == activity else { return }
            active = nil
            write(nil)
            return
        }
        let starting = active?.activity != activity
        if let current = active, !starting, current.turn.id == input.turn.id,
           current.snapshot.reviewed == input.reviewed,
           current.snapshot.remaining == input.turn.remaining,
           current.snapshot.revealed == input.revealed { return }
        let snapshot = input.turn.snapshot(reviewed: input.reviewed, revealed: input.revealed)
        active = Session(activity: activity, session: input.session, deck: input.deck,
                         db: db, notify: notify, turn: input.turn, snapshot: snapshot)
        if checkedActivity != activity {
            installed = false
            checkInstallation()
        }
        if installed, let current = active {
            Task { await publish(current) }
        }
    }

    private static func publish(_ current: Session) async {
        guard active?.snapshot.nonce == current.snapshot.nonce else { return }
        if current.snapshot.question == nil, let face = current.turn.face {
            let renderer = HomeReviewRenderer()
            let image = try? await renderer.render(
                face, revealed: current.snapshot.revealed,
                media: current.db.folder.appending(path: "collection.media")
            )
            // An app-side flip, grade or session change invalidates the render.
            guard active?.snapshot.nonce == current.snapshot.nonce else { return }
            active?.snapshot.image = image
        }
        if installed { write(active?.snapshot) }
    }

    // Let a slow first WebKit launch finish independently. The intent can
    // return a safe app link immediately and reload it once the image is ready.
    private static func publishFromIntent(_ current: Session) async {
        guard current.snapshot.question == nil, current.turn.face != nil else {
            await publish(current)
            return
        }
        let (events, completion) = AsyncStream<Bool>.makeStream()
        let timeout = Task {
            try await Task.sleep(for: .seconds(2))
            completion.yield(false)
        }
        Task {
            await publish(current)
            completion.yield(true)
            completion.finish()
        }
        for await rendered in events {
            timeout.cancel()
            if !rendered, installed, active?.snapshot.nonce == current.snapshot.nonce {
                write(active?.snapshot)
            }
            return
        }
    }

    private static func write(_ snapshot: HomeReviewSnapshot?) {
        #if !SWIFT_PACKAGE
        let file = HomeReviewSnapshot.file
        if snapshot == nil, file.map({ FileManager.default.fileExists(atPath: $0.path) }) != true { return }
        do {
            try HomeReviewSnapshot.store(snapshot, at: file)
        } catch {
            try? HomeReviewSnapshot.store(nil, at: file)
        }
        WidgetCenter.shared.reloadTimelines(ofKind: HomeReviewSnapshot.kind)
        #endif
    }

    public static func perform(nonce: String, action: String) async {
        guard let current = active else { write(nil); return }
        let card = current.snapshot
        guard card.nonce == nonce, inFlight == nil, card.expires > .now else { return }
        guard card.question != nil || card.image?.needsApp == false else { return }
        var event: [String: Any] = ["activity": current.activity, "action": action]
        if action == "reveal" {
            guard !card.revealed else { return }
            let answer = current.turn.snapshot(reviewed: card.reviewed, revealed: true)
            active = Session(activity: current.activity, session: current.session, deck: current.deck,
                             db: current.db, notify: current.notify, turn: current.turn, snapshot: answer)
            if let next = active { await publishFromIntent(next) }
            guard active?.snapshot.nonce == answer.nonce else { return }
            current.notify(event)
            return
        }
        guard card.revealed, ["again", "hard", "good", "easy"].contains(action) else { return }
        inFlight = nonce
        defer { inFlight = nil }
        do {
            let result = try await current.db.gradeFromHome(deck: current.deck, session: current.session,
                                                           token: current.turn.id, grade: action)
            guard active?.snapshot.nonce == nonce else { return }
            let count = card.reviewed + 1
            let next = result.next
            active = next.map {
                Session(activity: current.activity, session: current.session, deck: current.deck,
                        db: current.db, notify: current.notify, turn: $0,
                        snapshot: $0.snapshot(reviewed: count, revealed: false))
            }
            if next == nil, result.page != nil {
                // Replace the final answer immediately with a short, content-free receipt.
                write(HomeReviewSnapshot(nonce: "", expires: .now.addingTimeInterval(180),
                                         reviewed: count, remaining: 0, question: nil,
                                         answer: nil, intervals: []))
            } else if let pending = active {
                await publishFromIntent(pending)
                guard active?.snapshot.nonce == pending.snapshot.nonce else { return }
            } else {
                write(nil)
            }
            ReviewActivity.set(id: current.activity, reviewed: count, remaining: next?.remaining ?? 0)
            event["steps"] = result.steps
            event["page"] = result.page
            current.notify(event)
            // A background review may finish before the debounced aggregate
            // update runs. Refresh the idle queue while the intent is awake.
            if next == nil { await current.db.flushWidgets() }
        } catch {
            guard active?.snapshot.nonce == nonce else { return }
            active = nil
            write(nil)
            current.notify(["activity": current.activity, "action": "error"])
        }
    }
}
#endif
