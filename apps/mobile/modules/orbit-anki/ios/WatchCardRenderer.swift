#if os(iOS)
import UniformTypeIdentifiers
import WebKit

// Render Anki's existing card output at the wrist's viewport width. No deck
// code runs and WebKit never receives general access to the profile directory.
@MainActor
final class WatchCardRenderer: NSObject, WKURLSchemeHandler, WKNavigationDelegate {
    private let media: URL
    private var failed = false
    private var loaded = false

    private init(media: URL) { self.media = media }

    static func render(_ source: WatchFaceSource) async throws -> WatchFaceImage {
        let renderer = WatchCardRenderer(media: source.media)
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        config.setURLSchemeHandler(renderer, forURLScheme: "orbit-media")
        let width = CGFloat(source.face.width)
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: width, height: 1), configuration: config)
        web.navigationDelegate = renderer
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.overrideUserInterfaceStyle = .dark
        let document = """
        <!doctype html><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src orbit-media: data:; font-src orbit-media: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
        <meta name="color-scheme" content="dark">
        <style>
        body.card { color:#fff; background:transparent; margin:0; padding:4px;
                    overflow-wrap:anywhere; -webkit-text-size-adjust:100% }
        img,svg { max-width:100%; height:auto }
        \(source.css)
        </style><body class="card nightMode">\(source.html)</body>
        """
        web.loadHTMLString(document, baseURL: URL(string: "orbit-media://local/"))
        defer { web.stopLoading() }
        for _ in 0..<200 {
            if renderer.loaded || renderer.failed { break }
            try await Task.sleep(for: .milliseconds(25))
        }
        guard renderer.loaded, !renderer.failed else { throw URLError(.cannotLoadFromNetwork) }

        // Only this fixed script runs in the isolated client world. Avoid
        // capturing the first paint before local fonts or images decode.
        let layout = try await web.callAsyncJavaScript("""
            const images = [...document.images];
            await Promise.all(images.map(img => { img.loading = 'eager'; return img.decode() }));
            await document.fonts.ready;
            \(source.html.contains("image-occlusion-canvas") ? maskScript : "")
            const root = document.documentElement;
            return [root.scrollWidth, root.scrollHeight,
                    [document.body.innerText, ...Array.from(document.images, img => img.alt)].filter(Boolean).join(' ')];
            """, arguments: [:], in: nil, contentWorld: .defaultClient) as? [Any]
        guard let layout, layout.count == 3, let w = layout[0] as? Int, let h = layout[1] as? Int,
              let label = layout[2] as? String, !renderer.failed, (1...2048).contains(w),
              (1...4096).contains(h), w * h <= 1_000_000 else { throw URLError(.cannotDecodeContentData) }
        let snapshot = WKSnapshotConfiguration()
        snapshot.rect = CGRect(x: 0, y: 0, width: w, height: h)
        web.frame = snapshot.rect
        snapshot.snapshotWidth = NSNumber(value: Double(width * 2 / web.traitCollection.displayScale))
        let image = try await web.takeSnapshot(configuration: snapshot)
        guard let bytes = image.pngData(), bytes.count <= WatchFace.byteLimit else {
            throw URLError(.dataLengthExceedsMaximum)
        }
        return WatchFaceImage(face: source.face, bytes: bytes, label: label)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard !loaded, action.targetFrame?.isMainFrame == true,
              let scheme = action.request.url?.scheme, scheme == "orbit-media" || scheme == "about"
        else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded = true }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "local",
              let file = WatchFaceSource.mediaFile(url.path(percentEncoded: false), in: media),
              let type = UTType(filenameExtension: file.pathExtension),
              type.conforms(to: .image) || type.conforms(to: .font),
              let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            failed = true
            task.didFailWithError(URLError(.resourceUnavailable))
            return
        }
        task.didReceive(URLResponse(url: url, mimeType: type.preferredMIMEType,
                                    expectedContentLength: data.count, textEncodingName: nil))
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    // Stock Anki Image Occlusion normally calls anki.imageOcclusion.setup().
    // Interpret its declarative shape attributes in our isolated world instead.
    // Composite into a single canvas so a failed mask can't expose the image.
    private static let maskScript = """
        const container = document.querySelector('#image-occlusion-container');
        const img = container.querySelector('img');
        const canvas = container.querySelector('#image-occlusion-canvas');
        const shapes = document.querySelectorAll('div.cloze,div.cloze-highlight,div.cloze-inactive');
        if (!shapes.length || !document.querySelector('div.cloze,div.cloze-highlight')) throw Error('No mask');
        const w = canvas.width = 600;
        const height = Math.round(w * img.naturalHeight / img.naturalWidth);
        if (height < 1 || height > 8192) throw Error('Unsupported proportions');
        const h = canvas.height = height;
        const ctx = canvas.getContext('2d');
        const style = getComputedStyle(canvas);
        ctx.drawImage(img, 0, 0, w, h);
        for (const el of shapes) {
            const d = el.dataset;
            const inactive = el.classList.contains('cloze-inactive');
            if (inactive && d.occludeinactive !== '1') continue;
            const highlight = el.classList.contains('cloze-highlight');
            const kind = inactive ? 'inactive' : highlight ? 'highlight' : 'active';
            const num = value => {
                const n = Number(value);
                if (!Number.isFinite(n)) throw Error('Invalid mask');
                return n;
            };
            ctx.save();
            ctx.translate(w * num(d.left ?? 0), h * num(d.top ?? 0));
            ctx.rotate(2 * Math.PI * num(d.angle ?? 0) / 10000);
            ctx.fillStyle = style.getPropertyValue('--' + kind + '-shape-color').trim()
                || (inactive ? '#ffeba2' : highlight ? 'transparent' : '#ff8e8e');
            ctx.strokeStyle = highlight ? '#ff8e8e' : '#212121';
            ctx.lineWidth = 3;
            ctx.beginPath();
            switch (d.shape) {
                case 'rect':
                    ctx.rect(0, 0, w * num(d.width), h * num(d.height));
                    break;
                case 'ellipse': {
                    const x = w * num(d.rx), y = h * num(d.ry);
                    ctx.ellipse(x, y, x, y, 0, 0, 2 * Math.PI);
                    break;
                }
                case 'polygon': {
                    const points = d.points.trim().split(/\\s+/).map(pair => pair.split(',').map(num));
                    if (points.length < 3) throw Error('Invalid polygon');
                    const left = Math.min(...points.map(p => p[0])), top = Math.min(...points.map(p => p[1]));
                    for (const [x,y] of points) ctx.lineTo(w * (x-left), h * (y-top));
                    ctx.closePath();
                    break;
                }
                case 'text': {
                    const size = h * num(d.fontSize ?? 0.05) * num(d.scale ?? 1);
                    ctx.font = size + 'px sans-serif';
                    ctx.textBaseline = 'top';
                    ctx.fillStyle = d.fill || '#212121';
                    d.text.split('\\n').forEach((line,i) => ctx.fillText(line, 0, i * size * 1.25));
                    break;
                }
                default: throw Error('Unknown mask');
            }
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
        container.replaceChildren(canvas);
        canvas.style.cssText = 'display:block; width:100%;height:auto';
        document.getElementById('toggle')?.remove();
        """
}
#endif
