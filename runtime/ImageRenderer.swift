// A retained thumbnail records a Swift view value at its proposed logical
// size. Keep catalog images and vector paths in their original resolution
// until display. This is not a provider of arbitrary CoreGraphics bytes.
final class CGImage {
  var bitmap:UIImage?
  let width, height: Int
  let logicalSize: CGSize
  let content: any View
  var recording:ImageRecording?
  fileprivate let automatic:Int
  init?(_ content: any View, proposal:ProposedViewSize,scale: CGFloat) {
    let size=proposal.replacingUnspecifiedDimensions(by:viewport)
    self.automatic=(proposal.width==nil ? 1:0)+(proposal.height==nil ? 2:0)
    let w = size.width * scale, h = size.height * scale
    guard w > 0, h > 0, scale > 0, w <= 32768, h <= 32768 else { return nil }
    self.width = Int(w.rounded(.up))
    self.height = Int(h.rounded(.up))
    self.logicalSize = size
    self.content = content
  }
}
final class ImageRenderer<Content: View>: ObservableObject {
  var content: Content
  var scale: CGFloat = 1
  var proposedSize: ProposedViewSize = .unspecified
  var isOpaque = false
  init(content: Content) { self.content = content }
  var cgImage: CGImage? {
    CGImage(content,proposal:proposedSize,scale:scale)
  }
  var uiImage: UIImage? { cgImage.map { UIImage(cgImage:$0,scale:scale) } }
}

extension UIImage {
  convenience init(cgImage: CGImage, scale: CGFloat = 1) {
    self.init(token:cgImage.bitmap?.token ?? 0, size:CGSize(width:Double(cgImage.width)/scale,height:Double(cgImage.height)/scale))
    imageSource=cgImage.bitmap?.imageSource
    self.cgImage = cgImage
  }
}

private struct SnapshotContent:Primitive {
  let image:CGImage
  func emit(_ parent:UInt32,_ key:UInt64){ImageRecording.emit(image,parent,key)}
}
extension Image {
  enum Orientation { case up, upMirrored, down, downMirrored, left, leftMirrored, right, rightMirrored }
  init(_ image: CGImage, scale: CGFloat, orientation: Orientation = .up, label: Text) {
    self.init(uiImage: UIImage(cgImage:image,scale:scale))
    self.renderedLabel = controlTitle(label)
  }
  init(decorative image: CGImage, scale: CGFloat, orientation: Orientation = .up) {
    self.init(uiImage: UIImage(cgImage:image,scale:scale))
  }
  func emitImage(_ image: CGImage, parent: UInt32, key: UInt64) {
    let size = image.logicalSize
    let child = SnapshotContent(image:image).frame(width:size.width,height:size.height)
    let mode = flexible ? fit : "auto"
    let text = "renderedImage \(mode) \(size.width) \(size.height) \(image.automatic)\0\(renderedLabel)"
    let view = PocketElement(.effect,text,child)
    if flexible || image.automatic != 0 { view.emit(parent,key) }
    else { view.frame(width:size.width,height:size.height).emit(parent,key) }
  }
}
