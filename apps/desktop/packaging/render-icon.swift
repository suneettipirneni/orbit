import AppKit

let source = URL(fileURLWithPath: CommandLine.arguments[1])
let output = URL(fileURLWithPath: CommandLine.arguments[2])
guard let image = NSImage(contentsOf: source),
      let tiff = image.tiffRepresentation,
      let bitmap = NSBitmapImageRep(data: tiff),
      bitmap.pixelsWide == 1024, bitmap.pixelsHigh == 1024,
      let png = bitmap.representation(using: .png, properties: [:]) else {
    throw CocoaError(.fileReadCorruptFile)
}
try png.write(to: output)
