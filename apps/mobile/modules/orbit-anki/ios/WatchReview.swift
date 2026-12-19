import Foundation

extension WatchToday {
    init(_ snapshot: WidgetSnapshot) {
        self.init(updated: .now, nextDay: snapshot.nextDay, newCards: snapshot.newCards,
                  learning: snapshot.learning, review: snapshot.review,
                  answers: snapshot.reviewed, studySeconds: snapshot.studySeconds)
    }
}

extension Collection {
    // Check ownership and issue the command in one actor turn. A phone review
    // or sync commit can also retire the token inside the scheduler.
    func watchReply(_ request: WatchRequest) async -> WatchReply {
        do {
            switch request {
            case .today:
                let today = WatchToday(try widgetSnapshot())
                let roots = try JSONDecoder().decode([RootDeck].self, from: studyData(["action": "decks"]))
                // Parent limits already include descendants. Bound the immediate
                // reply for libraries with thousands of decks or very long names.
                var budget = 32_000
                var decks = [WatchDeck]()
                for root in roots where root.available > 0 {
                    let deck = WatchDeck(id: root.deckId, name: root.name, available: root.available)
                    budget -= try JSONEncoder().encode(deck).count + 1
                    guard budget >= 0 else { break }
                    decks.append(deck)
                }
                return .today(today, decks: decks, library: watchLibrary)
            case .current(let includeCard):
                if !includeCard, let phoneFrame { return .mirror(phoneFrame, nil) }
                return mirror()
            case .press(let press):
                guard let frame = phoneFrame, frame.accepts(press), let remotePress else { return .changed }
                phoneFrame = RemoteFrame(id: frame.id, action: .idle)
                remotePress(press)
                return .accepted
            case .start(let deck, let library):
                guard library == watchLibrary else { return .changed }
                if phoneFrame != nil { return mirror() }
                watchToken = nil
                let page = try watchCommand(["op": "next", "deck": deck])
                guard let turn = try JSONDecoder().decode(Page.self, from: page).turn else { return .finished }
                guard let card = turn.card else { return .usePhone }
                phonePage = String(decoding: page, as: UTF8.self)
                watchToken = card.id
                return .card(card)
            case .face(let face, let offset):
                if offset == 0 {
                    guard let source = faceSource(face) else { return .changed }
                    #if os(iOS)
                    let image = try await WatchCardRenderer.render(source)
                    guard owns(face) else { return .changed }
                    watchImage = image
                    #endif
                }
                guard owns(face), let image = watchImage, image.face == face else { return .changed }
                return image.fragment(offset: offset)
            case .grade(let token, let rating):
                guard phoneFrame == nil, watchToken == token else { return .changed }
                watchToken = nil
                _ = try watchCommand(["op": "grade", "token": token, "grade": rating.rawValue])
                // Loading a subsequent card is a separate request. Never retry
                // a write if a reply is lost after the scheduler committed it.
                return .saved
            }
        } catch {
            return .unavailable
        }
    }

    func setPhoneReview(_ frame: RemoteFrame?, handle: @escaping @Sendable (RemoteFrame) -> Void) {
        phoneFrame = frame
        remotePress = handle
        if frame != nil { watchToken = nil }
    }

    private func owns(_ face: WatchFace) -> Bool {
        guard let token = UUID(uuidString: face.token),
              let current = try? watchCommand(["op": "current"]),
              (try? JSONDecoder().decode(UUID.self, from: current)) == token else { return false }
        if let phoneFrame {
            return phoneFrame.id == token && phoneFrame.action == (face.answer ? .answer : .question)
        }
        return watchToken == face.token
    }

    func faceSource(_ face: WatchFace) -> WatchFaceSource? {
        guard (120...260).contains(face.width), owns(face), let phonePage,
              let turn = try? JSONDecoder().decode(Page.self, from: Data(phonePage.utf8)).turn,
              turn.id == face.token, turn.card?.formatted == true else { return nil }
        return WatchFaceSource(face: face, html: face.answer ? turn.face.back : turn.face.front,
                               css: turn.face.css, media: folder.appending(path: "collection.media"))
    }

    private func mirror() -> WatchReply {
        guard let frame = phoneFrame else { return .finished }
        guard frame.action != .idle, let phonePage,
              let turn = try? JSONDecoder().decode(Page.self, from: Data(phonePage.utf8)).turn,
              UUID(uuidString: turn.id) == frame.id else { return .mirror(frame, nil) }
        return .mirror(frame, turn.card)
    }

    private func watchCommand(_ command: Object) throws -> Data {
        try studyData(["action": "review", "command": command])
    }
}

private struct RootDeck: Decodable {
    let deckId, name: String
    let newCount, learnCount, reviewCount: Int
    var available: Int { newCount + learnCount + reviewCount }
}

private struct Page: Decodable {
    let turn: Turn?

    struct Turn: Decodable {
        struct Face: Decodable { let front, back, css: String }
        let id: String
        let face: Face
        let remaining: Int
        let intervals: [String]

        var card: WatchCard? {
            guard intervals.count == WatchRating.allCases.count else { return nil }
            // A snapshot can't play media, accept input or execute card code.
            for html in [face.front, face.back] {
                if html.range(of: #"\[(sound:|\[type:)|<(audio|video|iframe|input|object|embed)\b|\\\(|\\\["#,
                              options: [.regularExpression, .caseInsensitive]) != nil { return nil }
                if html.range(of: #"<(script|canvas)\b"#, options: [.regularExpression, .caseInsensitive]) != nil,
                   !html.contains("image-occlusion-canvas") { return nil }
            }
            return textCard ?? WatchCard(id: id, question: "", answer: "", remaining: remaining,
                                         intervals: intervals, formatted: true)
        }

        // Only stock Basic styling can be replaced by native Dynamic Type.
        var textCard: WatchCard? {
            guard face.front.utf8.count + face.back.utf8.count <= 12_000,
                  face.css.filter({ !$0.isWhitespace }) ==
                    ".card{font-family:arial;font-size:20px;line-height:1.5;text-align:center;color:black;background-color:white;}",
                  let divider = face.back.range(of: #"<hr\s+id=["']?answer["']?\s*/?>"#,
                                                options: [.regularExpression, .caseInsensitive]),
                  face.back[..<divider.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
                    == face.front.trimmingCharacters(in: .whitespacesAndNewlines),
                  let question = plain(face.front),
                  let answer = plain(String(face.back[divider.upperBound...])),
                  intervals.count == WatchRating.allCases.count else { return nil }
            return WatchCard(id: id, question: question, answer: answer, remaining: remaining, intervals: intervals)
        }

        private func plain(_ html: String) -> String? {
            let raw = html.replacingOccurrences(of: #"<br\s*/?>"#, with: "\n",
                                                 options: [.regularExpression, .caseInsensitive])
            guard raw.range(of: #"[<>]|\[sound:|&(?!(amp|lt|gt|nbsp|quot|#39);)"#,
                            options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
            let text = raw.replacingOccurrences(of: "&lt;", with: "<")
                .replacingOccurrences(of: "&gt;", with: ">")
                .replacingOccurrences(of: "&nbsp;", with: " ")
                .replacingOccurrences(of: "&quot;", with: "\"")
                .replacingOccurrences(of: "&#39;", with: "'")
                .replacingOccurrences(of: "&amp;", with: "&")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return text.isEmpty ? nil : text
        }
    }
}

struct WatchFaceSource: Sendable {
    let face: WatchFace
    let html, css: String
    let media: URL
}

struct WatchFaceImage: Sendable {
    let face: WatchFace
    let bytes: Data
    let label: String

    func fragment(offset: Int) -> WatchReply {
        guard bytes.count <= WatchFace.byteLimit, bytes.indices.contains(offset) else { return .usePhone }
        // Leave room for base64, JSON escaping and accessibility text.
        let end = min(offset + 32_768, bytes.count)
        return .fragment(bytes.subdata(in: offset..<end), last: end == bytes.count,
                         label: offset == 0 ? String(decoding: label.utf8.prefix(2048), as: UTF8.self) : "")
    }
}

extension WatchFaceSource {
    static func mediaFile(_ path: String, in directory: URL) -> URL? {
        let name = String(path.dropFirst())
        guard path.first == "/", !name.isEmpty, !name.contains("/"), !name.contains("\\"),
              !name.contains("\0"), name != ".", name != ".." else { return nil }
        let file = directory.appending(component: name)
        guard let info = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
              info.isSymbolicLink == false, info.isRegularFile == true, let size = info.fileSize,
              size <= 16_000_000 else { return nil }
        return file
    }
}
