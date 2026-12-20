import Foundation

struct HomeReviewTurn: Decodable, Sendable {
    struct Face: Decodable, Sendable {
        let front, back: String
        var css: String?

        // Don't strip HTML and silently lose a diagram, equation or cloze.
        // Rich content goes through the app-side snapshot renderer.
        private func text(_ html: String) -> String? {
            let value = html.replacingOccurrences(of: #"<br\s*/?>"#, with: "\n",
                                                  options: [.regularExpression, .caseInsensitive])
            guard value.range(of: #"<[^>]+>|\[\[type:|\$\$|\[sound:|\\\(|\\\[|&(?!(amp|lt|gt|nbsp|quot|#39);)"#,
                              options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
            let plain = value.replacingOccurrences(of: "&lt;", with: "<")
                .replacingOccurrences(of: "&gt;", with: ">")
                .replacingOccurrences(of: "&nbsp;", with: " ")
                .replacingOccurrences(of: "&quot;", with: "\"")
                .replacingOccurrences(of: "&#39;", with: "'")
                .replacingOccurrences(of: "&amp;", with: "&")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return !plain.isEmpty && plain.count <= 320 ? plain : nil
        }

        var plainQuestion: String? {
            guard css == nil || css?.contains("font-family: arial;") == true,
                  front.utf8.count <= 8192 else { return nil }
            return text(front)
        }

        var sides: (String, String)? {
            guard let prompt = plainQuestion, front.utf8.count + back.utf8.count <= 8192,
                  let separator = back.range(of: #"<hr\s+id=["']?answer["']?\s*/?>"#,
                                             options: [.regularExpression, .caseInsensitive]),
                  back[..<separator.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
                    == front.trimmingCharacters(in: .whitespacesAndNewlines),
                  let response = text(String(back[separator.upperBound...]))
            else { return nil }
            return (prompt, response)
        }
    }

    let id: String
    let remaining: Int
    let intervals: [String]
    let face: Face?

    func snapshot(reviewed: Int, revealed: Bool, now: Date = .now) -> HomeReviewSnapshot {
        let sides = revealed ? face?.sides : nil
        let fits = (sides?.0.count ?? 0) + (sides?.1.count ?? 0) <= 220
        // A long or illustrated answer should never shrink a short prompt.
        let question = revealed ? (fits ? sides?.0 : nil) : face?.plainQuestion
        return HomeReviewSnapshot(nonce: UUID().uuidString, expires: now.addingTimeInterval(3600),
                                  reviewed: reviewed, remaining: remaining, question: question,
                                  answer: fits ? sides?.1 : nil, intervals: revealed ? intervals : [],
                                  revealed: revealed)
    }
}

struct HomeReviewResult: Sendable {
    let steps: [Int]
    let page: String?
    let next: HomeReviewTurn?
}

extension Collection {
    // No suspension between checking the ticket, committing and issuing the next turn.
    // Both app and widget use this same collection actor and Rust review session.
    func gradeFromHome(deck: String, session: String, token: String, grade: String) throws -> HomeReviewResult {
        struct Receipt: Decodable { let steps: [Int] }
        struct Page: Decodable { let turn: HomeReviewTurn? }
        let decoder = JSONDecoder()
        let issued = try studyData(["action": "review", "command": ["op": "current"]])
        guard let current = try decoder.decode(UUID?.self, from: issued), current == UUID(uuidString: token) else {
            throw OrbitError("This card is no longer active.")
        }
        func command(_ op: String) throws -> Data {
            try studyData(["action": "review", "command": [
                "op": op, "token": token, "grade": grade, "session": session
            ]])
        }
        let steps: [Int]
        do {
            steps = try decoder.decode(Receipt.self, from: command("grade")).steps
        } catch {
            // A lost reply can follow a durable commit. Never repeat a grade.
            guard let receipt = try? decoder.decode([Int].self, from: command("result")) else { throw error }
            steps = receipt
        }
        // Retire the old Watch controls until React presents the new turn.
        if phoneFrame?.id == current { phoneFrame = RemoteFrame(id: current, action: .idle) }
        guard let data = try? phoneStudy(["action": "review", "command": ["op": "next", "deck": deck]]),
              let page = try? decoder.decode(Page.self, from: Data(data.utf8)) else {
            return HomeReviewResult(steps: steps, page: nil, next: nil)
        }
        return HomeReviewResult(steps: steps, page: data, next: page.turn)
    }
}
