import WASILibc

extension CGAffineTransform {
  func translatedBy(x: CGFloat, y: CGFloat) -> Self {
    Self(a:a, b:b, c:c, d:d, tx:tx + a*x + c*y, ty:ty + b*x + d*y)
  }
  func scaledBy(x: CGFloat, y: CGFloat) -> Self {
    Self(a:a*x, b:b*x, c:c*y, d:d*y, tx:tx, ty:ty)
  }
  func rotated(by angle: CGFloat) -> Self {
    let x = cos(angle), y = sin(angle)
    return Self(a:a*x + c*y, b:b*x + d*y, c:c*x - a*y, d:d*x - b*y, tx:tx, ty:ty)
  }
}

extension GraphicsContext {
  enum Filter {case blur(radius:CGFloat)}
  mutating func addFilter(_ filter:Filter){
    switch filter{
      case .blur(let radius):
        guard radius>0,radius.isFinite else{return}
        blurRadius=min(128,(blurRadius*blurRadius+radius*radius).squareRoot())
    }
  }
  mutating func translateBy(x: CGFloat, y: CGFloat) { transform = transform.translatedBy(x:x,y:y) }
  mutating func scaleBy(x: CGFloat, y: CGFloat) { transform = transform.scaledBy(x:x,y:y) }
  mutating func rotate(by angle: Angle) { transform = transform.rotated(by:angle.radians) }
  func drawLayer(content: (inout GraphicsContext) throws -> Void) rethrows {
    var layer = self
    try content(&layer)
  }

  // A drawing stream is shared by context copies. Emit a matrix only when
  // a paint observes a different one. Opaque primitive batches stay intact.
  func applyTransform() {
    if stream.clipping !== clipping{
      // Clips belong to the copied context. A nested clip can extend the
      // current one cheaply. Switching branches restores the uncut canvas.
      if stream.clipping != nil && clipping?.previous === stream.clipping{
        clipping?.append(to:stream,after:stream.clipping)
      }else{
        stream.words.append(contentsOf:[11,clipping == nil ? 0:1,0,0,0,0,0,0])
        stream.matrix = .identity
        stream.blendMode = .normal
        stream.blurRadius=0
        clipping?.append(to:stream,after:nil)
      }
      stream.clipping=clipping
    }
    if stream.blendMode != blendMode{
      let mode=UInt32(BlendMode.allCases.firstIndex(of:blendMode) ?? 0)
      stream.words.append(contentsOf:[10,mode,0,0,0,0,0,0])
      stream.blendMode=blendMode
    }
    if stream.blurRadius != blurRadius{
      stream.words.append(contentsOf:[9,bits(blurRadius),0,0,0,0,0,0])
      stream.blurRadius=blurRadius
    }
    let t = transform
    guard stream.matrix != t else { return }
    stream.words.append(contentsOf: [6,bits(t.a),bits(t.b),bits(t.c),bits(t.d),bits(t.tx),bits(t.ty),0])
    stream.matrix = transform
  }

  func draw(_ image: Image, at point: CGPoint, anchor: UnitPoint = .center) {
    drawAsset(image, point, anchor, nil)
  }
  func draw(_ image: Image, in rect: CGRect) {
    drawAsset(image, rect.origin, .topLeading, rect.size)
  }
  private func drawAsset(_ image: Image, _ point: CGPoint, _ anchor: UnitPoint, _ size: CGSize?) {
    let name = image.named ?? image.systemName
    let length = name.utf8.count
    guard length > 0, length < 4096 else { return }
    applyTransform()
    let count = (length + 3) / 4
    let kind: UInt32 = image.named != nil ? 7 : 7 | (1 << 8)
    stream.words.append(contentsOf: [
      kind, UInt32(length), bits(point.x), bits(point.y), bits(size?.width ?? -1),
      bits(size?.height ?? -1), bits(opacity), UInt32(count+2), bits(anchor.x), bits(anchor.y)
    ])
    let start = stream.words.count * 4
    stream.words.append(contentsOf: repeatElement(0, count: count))
    stream.words.withUnsafeMutableBytes { $0[start...].copyBytes(from: name.utf8) }
  }
}
