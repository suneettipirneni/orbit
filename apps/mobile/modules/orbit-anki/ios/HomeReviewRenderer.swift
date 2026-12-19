#if os(iOS)
import UIKit
import UniformTypeIdentifiers
import WebKit

// Give the isolated document read access to a single media filename at a
// time. Never grant WKWebView access to the collection folder or network.
@MainActor
private final class CardMedia: NSObject, WKURLSchemeHandler {
    private let folder: URL
    init(folder: URL) { self.folder = folder.resolvingSymlinksInPath() }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url
        let name = String((url?.path(percentEncoded: false) ?? "").dropFirst())
        guard let url, url.host == "media", !name.isEmpty,
              name != ".", name != "..", !name.contains("/"), !name.contains("\\") else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let file = folder.appendingPathComponent(name)
        guard let type = UTType(filenameExtension: file.pathExtension),
              type.conforms(to: .image) || type.conforms(to: .font),
              let info = try? file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey, .fileSizeKey]),
              info.isRegularFile == true, info.isSymbolicLink != true, (info.fileSize ?? 0) < 16_000_000,
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let mime = type.preferredMIMEType
        task.didReceive(URLResponse(url: url, mimeType: mime, expectedContentLength: data.count,
                                    textEncodingName: nil))
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

@MainActor
final class HomeReviewRenderer: NSObject, WKNavigationDelegate {
    private var ready = false
    private let navigation = AsyncThrowingStream<Void, Error>.makeStream()

    // Loan one warm WebKit process to successive sides of this review. A
    // concurrent render gets its own view and never navigates an in-flight one.
    @MainActor final class Pool {
        // WKWebView's delegate is weak. Keep navigation blocked even while idle.
        fileprivate var idle: (web: WKWebView, delegate: HomeReviewRenderer)?
        fileprivate let media: URL
        init(media: URL) { self.media = media }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard !ready, action.targetFrame?.isMainFrame == true,
              let url = action.request.url, url.scheme == "about" || url.absoluteString == "orbit-card://media/"
        else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        self.navigation.continuation.finish()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) { self.navigation.continuation.finish(throwing: error) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!,
                 withError error: Error) { self.navigation.continuation.finish(throwing: error) }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        navigation.continuation.finish(throwing: URLError(.cannotLoadFromNetwork))
    }

    private static func resource(_ name: String) -> String? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "js") else { return nil }
        return try? String(contentsOf: url, encoding: .utf8)
    }

    private static let renderer = resource("card-snapshot")
    private static let math = resource("temml.min")

    func render(_ face: HomeReviewTurn.Face, revealed: Bool, media: URL, pool: Pool? = nil) async throws -> HomeReviewSnapshot.RenderedFace? {
        guard let renderer = Self.renderer else { return nil }
        let side = revealed ? face.back : face.front
        let content = side.replacingOccurrences(of: #"\[sound:[^\]]+\]"#, with: "<audio></audio>",
                                               options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"\[\[type:[^\]]+\]\]"#, with: "<input placeholder='Type in Orbit'>",
                                  options: .regularExpression)
        let frame = CGRect(x: 0, y: 0, width: 320, height: 1)
        let web: WKWebView
        if let warm = pool?.idle, pool?.media == media {
            pool?.idle = nil
            web = warm.web
            web.frame = frame
        } else {
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            configuration.defaultWebpagePreferences.allowsContentJavaScript = false
            configuration.setURLSchemeHandler(CardMedia(folder: media), forURLScheme: "orbit-card")
            web = WKWebView(frame: frame, configuration: configuration)
        }
        web.navigationDelegate = self
        web.overrideUserInterfaceStyle = .light
        defer {
            web.stopLoading()
        }
        web.loadHTMLString("""
        <!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src orbit-card: data:; font-src orbit-card: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
        <style>body {font: 18px -apple-system;} \(face.css ?? "")
        body.card{margin:0;padding:10px;overflow-wrap:anywhere}
        img,svg,canvas{max-width:100%;max-height:148px;object-fit:contain}
        table{max-width:100%} *{animation:none!important;transition:none!important}
        </style><body class="card">\(content)</body>
        """, baseURL: URL(string: "orbit-card://media/"))
        let timeout = Task {
            try await Task.sleep(for: .seconds(8))
            navigation.continuation.finish(throwing: URLError(.timedOut))
        }
        defer { timeout.cancel() }
        for try await _ in navigation.stream {}
        try Task.checkCancellation()
        // Only bundled code runs, in a world isolated from the card.
        let math = side.contains("\\") || side.contains("$") ? Self.math ?? "" : ""
        let script = math + "\n" + renderer + "\nreturn await renderCard();"
        guard let info = try await web.callAsyncJavaScript(script, arguments: [:], in: nil,
                                                           contentWorld: .defaultClient) as? [String: Any],
              let height = info["height"] as? Int, (1...3000).contains(height),
              let width = info["width"] as? Int, width <= 640 else { return nil }
        try Task.checkCancellation()
        // Capture the document as vector content without waiting for an
        // onscreen GPU frame. Only the rasterized face leaves the app.
        let config = WKPDFConfiguration()
        let bounds = CGRect(x: 0, y: 0, width: max(320, width), height: height)
        web.frame = bounds
        config.rect = bounds
        let pdf = try await web.pdf(configuration: config)
        guard let provider = CGDataProvider(data: pdf as CFData),
              let document = CGPDFDocument(provider), document.numberOfPages == 1,
              let page = document.page(at: 1) else { return nil }
        let box = page.getBoxRect(.mediaBox)
        guard box.width > 0, box.height > 0 else { return nil }
        // Preserve the whole side and bound the decoded image cost, even
        // for unusually tall templates. SwiftUI fits it above the controls.
        let scale = min(640 / box.width, 1024 / box.height)
        let size = CGSize(width: ceil(box.width * scale), height: ceil(box.height * scale))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let rasterizer = UIGraphicsImageRenderer(size: size, format: format)
        let data = rasterizer.jpegData(withCompressionQuality: 0.9) { output in
            let ctx = output.cgContext
            ctx.setFillColor(UIColor.white.cgColor)
            ctx.fill(CGRect(origin: .zero, size: size))
            ctx.translateBy(x: 0, y: box.height * scale)
            ctx.scaleBy(x: scale, y: -scale)
            ctx.drawPDFPage(page)
        }
        if pool?.media == media, !Task.isCancelled { pool?.idle = (web, self) }
        return .init(data: data, label: info["label"] as? String ?? "Card",
                     needsApp: info["needsApp"] as? Bool ?? true)
    }
}
#endif
