#if os(iOS)
import Foundation
import WidgetKit

private extension HomeReviewSnapshot {
    // Keep the existing image fallback for dense text without making a
    // successful WebKit render a prerequisite for displaying that text.
    var shouldRenderImage: Bool {
        guard let question else { return true }
        return question.count + (answer?.count ?? 0) > (revealed ? 220 : 320)
    }
}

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
        let pool: HomeReviewRenderer.Pool
        var snapshot: HomeReviewSnapshot
    }
    // Only the current question owns a speculative render. The answer stays
    // in process until a matching reveal consumes it, never in the app group.
    private typealias Render = Task<HomeReviewSnapshot.RenderedFace?, Never>
    private static var prepared: Render?
    private static var active: Session? {
        didSet {
            if oldValue?.snapshot.nonce != active?.snapshot.nonce {
                prepared?.cancel()
                prepared = nil
            }
        }
    }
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
        guard let activity = active?.activity else { return }
        checkedActivity = activity
        #if !SWIFT_PACKAGE
        WidgetCenter.shared.getCurrentConfigurations { result in
            guard let configurations = try? result.get() else { return }
            let enabled = configurations.contains { $0.kind == HomeReviewSnapshot.kind }
            Task { @MainActor in
                await installationChanged(activity: activity, enabled: enabled)
            }
        }
        #endif
    }

    static func installationChanged(activity: String, enabled: Bool) async {
        guard checkedActivity == activity, enabled != installed else { return }
        installed = enabled
        if enabled, let current = active { await publish(current) }
        else {
            prepared?.cancel()
            prepared = nil
            write(nil)
        }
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
        let pool = !starting && active?.db === db ? active?.pool : nil
        active = Session(activity: activity, session: input.session, deck: input.deck,
                         db: db, notify: notify, turn: input.turn,
                         pool: pool ?? .init(media: db.folder.appending(path: "collection.media")),
                         snapshot: snapshot)
        if checkedActivity != activity {
            installed = false
            checkInstallation()
        }
        if installed, let current = active {
            Task { await publish(current) }
        }
    }

    private static func prepareAnswer(_ current: Session) {
        guard !current.snapshot.revealed, prepared == nil,
              current.snapshot.question != nil || current.snapshot.image?.needsApp == false,
              let face = current.turn.face,
              current.turn.snapshot(reviewed: current.snapshot.reviewed, revealed: true).shouldRenderImage
        else { return }
        let media = current.db.folder.appending(path: "collection.media")
        prepared = Task(priority: .utility) {
            guard !Task.isCancelled else { return nil }
            return try? await HomeReviewRenderer().render(face, revealed: true, media: media, pool: current.pool)
        }
    }

    private static func publish(_ current: Session, answer: Render? = nil,
                                reload: () -> Bool = { true }) async {
        guard active?.snapshot.nonce == current.snapshot.nonce else { return }
        if current.snapshot.shouldRenderImage, let face = current.turn.face {
            var image = await answer?.value
            if image == nil, active?.snapshot.nonce == current.snapshot.nonce {
                image = try? await HomeReviewRenderer().render(
                    face, revealed: current.snapshot.revealed,
                    media: current.db.folder.appending(path: "collection.media"), pool: current.pool
                )
            }
            // An app-side flip, grade or session change invalidates the render.
            guard active?.snapshot.nonce == current.snapshot.nonce else { return }
            active?.snapshot.image = image
        }
        if installed, let visible = active {
            write(visible.snapshot, reload: reload())
            prepareAnswer(visible)
        }
    }

    // Let a slow first WebKit launch finish independently. The intent can
    // return a safe app link immediately and reload it once the image is ready.
    private static func publishFromIntent(_ current: Session,
                                          answer: Render? = nil) async {
        guard current.snapshot.shouldRenderImage, current.turn.face != nil else {
            // WidgetKit automatically fetches the timeline when perform returns.
            if installed {
                write(current.snapshot, reload: false)
                prepareAnswer(current)
            }
            return
        }
        let (events, completion) = AsyncStream<Bool>.makeStream()
        var timedOut = false
        let timeout = Task {
            try await Task.sleep(for: .seconds(2))
            completion.yield(false)
        }
        Task {
            await publish(current, answer: answer) { timedOut }
            completion.yield(true)
            completion.finish()
        }
        for await rendered in events {
            timeout.cancel()
            if !rendered, installed, active?.snapshot.nonce == current.snapshot.nonce {
                timedOut = true
                write(active?.snapshot, reload: false)
            }
            return
        }
    }

    private static func write(_ snapshot: HomeReviewSnapshot?, reload: Bool = true) {
        #if !SWIFT_PACKAGE
        let file = HomeReviewSnapshot.file
        if snapshot == nil, file.map({ FileManager.default.fileExists(atPath: $0.path) }) != true { return }
        do {
            try HomeReviewSnapshot.store(snapshot, at: file)
        } catch {
            try? HomeReviewSnapshot.store(nil, at: file)
        }
        if reload { WidgetCenter.shared.reloadTimelines(ofKind: HomeReviewSnapshot.kind) }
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
            let render = prepared
            prepared = nil
            let answer = current.turn.snapshot(reviewed: card.reviewed, revealed: true)
            active?.snapshot = answer
            if let next = active { await publishFromIntent(next, answer: render) }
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
                        db: current.db, notify: current.notify, turn: $0, pool: current.pool,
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
