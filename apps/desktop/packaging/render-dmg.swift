import AppKit

// Finder places the icons at (166, 222) and (474, 222) from the top left.
// AppKit draws from the bottom left, so the arrow sits at y = 178.
let canvas = NSRect(x: 0, y: 0, width: 640, height: 400)
let blue = NSColor(srgbRed: 0, green: 0.43, blue: 0.69, alpha: 1)

func centered(_ text: String, y: CGFloat, font: NSFont, color: NSColor) {
    let line = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color])
    line.draw(at: NSPoint(x: canvas.midX - line.size().width / 2, y: y))
}

func drawBackground() {
    let sky = NSColor(srgbRed: 0.78, green: 0.91, blue: 1, alpha: 1)
    NSGradient(starting: .white, ending: sky)!.draw(
        in: canvas, relativeCenterPosition: NSPoint(x: -0.1, y: 0.25))

    // A family of tilted orbits frames the two live Finder items.
    NSGraphicsContext.saveGraphicsState()
    let tilt = NSAffineTransform()
    tilt.translateX(by: 320, yBy: 190)
    tilt.rotate(byDegrees: 13)
    tilt.concat()
    for (index, angle) in [141.0, 309.0, 127.0].enumerated() {
        let a = CGFloat(332 + index * 54)
        let b = CGFloat(191 + index * 30)
        let ring = NSBezierPath(ovalIn: NSRect(x: -a, y: -b, width: 2*a, height: 2*b))
        blue.withAlphaComponent(0.19).setStroke()
        ring.stroke()
        let t = angle * .pi / 180
        let r = CGFloat(6 - index)
        let dot = NSBezierPath(ovalIn: NSRect(
            x: a*cos(t) - r, y: b*sin(t) - r, width: 2*r, height: 2*r))
        blue.withAlphaComponent(0.7).setFill()
        dot.fill()
    }
    NSGraphicsContext.restoreGraphicsState()

    centered("Install Orbit", y: 310, font: .systemFont(ofSize: 32, weight: .bold),
             color: NSColor(srgbRed: 0.04, green: 0.16, blue: 0.27, alpha: 1))
    centered("Drag Orbit to Applications", y: 280, font: .systemFont(ofSize: 17),
             color: NSColor(srgbRed: 0.17, green: 0.31, blue: 0.43, alpha: 1))

    let arrow = NSBezierPath()
    arrow.move(to: NSPoint(x: 275, y: 178))
    arrow.curve(to: NSPoint(x: 365, y: 178), controlPoint1: NSPoint(x: 305, y: 196),
                controlPoint2: NSPoint(x: 335, y: 196))
    arrow.line(to: NSPoint(x: 346, y: 173))
    arrow.move(to: NSPoint(x: 365, y: 178))
    arrow.line(to: NSPoint(x: 360, y: 197))
    arrow.lineWidth = 4
    arrow.lineJoinStyle = .round
    arrow.lineCapStyle = .round
    blue.setStroke()
    arrow.stroke()
}

// dmgbuild combines the paired PNGs into a multi-resolution TIFF.
let output = URL(fileURLWithPath: CommandLine.arguments[1])
for scale in [1, 2] {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 640 * scale,
        pixelsHigh: 400 * scale, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
        isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    bitmap.size = canvas.size
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    drawBackground()
    NSGraphicsContext.restoreGraphicsState()
    let name = scale == 1 ? "installer.png" : "installer@2x.png"
    try bitmap.representation(using: .png, properties: [:])!.write(to: output.appendingPathComponent(name))
}
