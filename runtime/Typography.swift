enum ContentMode { case fit, fill }

struct Font: Hashable {
  enum Weight: String { case ultraLight, thin, light, regular, medium, semibold, bold, heavy, black }
  enum Design: String { case `default`, rounded, serif, monospaced }
  enum TextStyle: String {
    case largeTitle, title, title2, title3, headline, body, callout, subheadline, footnote, caption, caption2
    case extraLargeTitle,extraLargeTitle2
    static var caption1:Self{.caption}
    static var title1:Self{.title}
  }
  fileprivate var style: TextStyle?
  fileprivate var points: Double?
  fileprivate var design: Design = .default
  fileprivate var weight: Weight?
  fileprivate var tabular=false
  fileprivate var slanted=false
  static let largeTitle = Self(style: .largeTitle)
  static let extraLargeTitle=Self(points:36)
  static let extraLargeTitle2=Self(points:28)
  static let title = Self(style: .title)
  static let title2 = Self(style: .title2)
  static let title3 = Self(style: .title3)
  static let headline = Self(style: .headline)
  static let body = Self(style: .body)
  static let callout = Self(style: .callout)
  static let subheadline = Self(style: .subheadline)
  static let footnote = Self(style: .footnote)
  static let caption = Self(style: .caption)
  static let caption2 = Self(style: .caption2)

  static func system(size: CGFloat, weight: Weight = .regular, design: Design = .default) -> Self {
    Self(points: size, design: design, weight: weight)
  }
  static func custom(_ name:String,size:CGFloat,relativeTo style:TextStyle = .body)->Self {
    let family=name.lowercased()
    let mono=["mono","courier","menlo","consolas","sfmono"].contains(where:family.contains)
    let serif=["times","serif","georgia","baskerville","palatino"].contains(where:family.contains)
    return system(size:size,weight:family.contains("bold") ? .bold : .regular,
      design:mono ? .monospaced : serif ? .serif : .default)
  }
  static func custom(_ name:String,fixedSize size:CGFloat)->Self{custom(name,size:size)}
  static func system(_ style: TextStyle, design: Design = .default, weight: Weight? = nil) -> Self {
    Self(style: style, design: design, weight: weight)
  }
  func weight(_ weight: Weight) -> Self {
    var copy = self
    copy.weight = weight
    return copy
  }
  func bold() -> Self { weight(.bold) }
  func italic() -> Self {
    var copy=self
    copy.slanted=true
    return copy
  }
  func monospacedDigit() -> Self {
    var copy=self
    copy.tabular=true
    return copy
  }
  func monospaced() -> Self {
    var copy = self
    copy.design = .monospaced
    return copy
  }
}

enum ControlSize:String {case mini,small,regular,large,extraLarge}
extension Font {
  init(_ font:UIFont){
    self = .system(size:font.pointSize,weight:font.weight,design:font.mono ? .monospaced:font.design)
  }
}
extension View {
  func fontDesign(_ design:Font.Design?)->PocketElement {
    PocketElement(.textStyle,"design "+(design ?? .default).rawValue,self)
  }
  func controlSize(_ size:ControlSize)->PocketElement {
    PocketElement(.effect,"controlSize "+size.rawValue,self)
  }
  func baselineOffset(_ value:CGFloat)->PocketElement { PocketElement(.textStyle,"baseline "+String(value),self) }
  func tracking(_ amount:CGFloat)->PocketElement{PocketElement(.textStyle,"tracking "+String(amount),self)}
  func kerning(_ amount:CGFloat)->PocketElement{tracking(amount)}
  func lineSpacing(_ amount: CGFloat) -> PocketElement {
    PocketElement(.textStyle, "lineSpacing " + String(amount), self)
  }
  func font(_ font: Font) -> PocketElement {
    var label: PocketElement
    if let style = font.style {
      label = PocketElement(.font, style.rawValue, self)
    } else {
      label = PocketElement(.size, String(font.points ?? 17), self)
    }
    if let weight = font.weight { label = label.fontWeight(weight) }
    if font.design != .default { label = PocketElement(.textStyle, "design " + font.design.rawValue, label) }
    if font.tabular { label=label.monospacedDigit() }
    if font.slanted { label=label.italic() }
    return label
  }
  func monospacedDigit() -> PocketElement { PocketElement(.textStyle, "digits", self) }
  func monospaced(_ active:Bool=true) -> PocketElement {fontDesign(active ? .monospaced:nil)}
  func italic(_ active: Bool = true) -> PocketElement { PocketElement(.textStyle, active ? "italic" : "normal", self) }
  func strikethrough(_ active: Bool = true, color: Color? = nil) -> PocketElement {
    PocketElement(.textStyle, active ? "strike " + (color?.rawValue ?? "currentColor") : "", self)
  }
  func underline(_ active: Bool = true, color: Color? = nil) -> PocketElement {
    PocketElement(.textStyle, active ? "underline " + (color?.rawValue ?? "currentColor") : "", self)
  }
  func textCase(_ value: TextCase?) -> PocketElement {
    PocketElement(.textStyle, "case " + (value?.rawValue ?? "none"), self)
  }
}
enum TextCase: String { case uppercase, lowercase }
