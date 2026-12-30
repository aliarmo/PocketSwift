import AppKit
import CoreGraphics
import Foundation

// A native reference for the pinned PDF catalog. Process one page at a
// time and use the same point-to-pixel scale for both rendering engines.
enum ReferenceError: Error { case invalidPage(Int), bitmap(Int) }
guard let count = Int(CommandLine.arguments.last ?? ""), (1...1024).contains(count) else {
    throw ReferenceError.invalidPage(-1)
}
for index in 0..<count {
    try autoreleasepool {
        let url = URL(fileURLWithPath: "\(index).pdf")
        guard let pdf = CGPDFDocument(url as CFURL), pdf.numberOfPages == 1,
              let page = pdf.page(at: 1) else { throw ReferenceError.invalidPage(index) }
        let box = page.getBoxRect(.mediaBox)
        guard box.width > 0, box.height > 0, box.width.isFinite, box.height.isFinite
            else { throw ReferenceError.invalidPage(index) }
        let scale = min(3.0, 512.0 / max(box.width, box.height))
        let width = max(1, Int(ceil(box.width * scale)))
        let height = max(1, Int(ceil(box.height * scale)))
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let canvas = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                     bytesPerRow: width * 4, space: space,
                                     bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { throw ReferenceError.bitmap(index) }
        canvas.scaleBy(x: CGFloat(width) / box.width, y: CGFloat(height) / box.height)
        canvas.translateBy(x: -box.minX, y: -box.minY)
        canvas.drawPDFPage(page)
        guard let image = canvas.makeImage(),
              let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
            else { throw ReferenceError.bitmap(index) }
        try png.write(to: URL(fileURLWithPath: "\(index).png"))
    }
}
