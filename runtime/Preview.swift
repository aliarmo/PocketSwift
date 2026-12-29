// Small SwiftUI-compatible view vocabulary. The browser receives data, never HTML.
private var actions: [() -> Void] = []
private var render: () -> Void = {}

@propertyWrapper final class State<T> {
  var wrappedValue: T
  init(wrappedValue: T) { self.wrappedValue = wrappedValue }
  var projectedValue: State<T> { self }
}

protocol App {
  associatedtype Body: Scene
  var body: Body { get }
}
protocol Scene { var root: any View { get } }
struct WindowGroup: Scene {
  let root: any View
  init(@ViewBuilder content: () -> Group) { root = content() }
}

protocol View {
  associatedtype Body: View
  @ViewBuilder var body: Body { get }
  func output() -> String
}
extension View {
  func output() -> String { body.output() }
}
protocol Primitive: View where Body == Never {}
extension Primitive { var body: Never { fatalError() } }
extension Never: View {
  var body: Never { return fatalError() }
  func output() -> String { fatalError() }
}

@resultBuilder enum ViewBuilder {
  static func buildBlock(_ views: any View...) -> Group { Group(views) }
  static func buildEither(first: Group) -> Group { first }
  static func buildEither(second: Group) -> Group { second }
  static func buildOptional(_ v: Group?) -> Group { v ?? Group([]) }
  static func buildArray(_ items: [Group]) -> Group { Group(items) }
}
struct Group: Primitive {
  let children: [any View]
  init(_ children: [any View]) { self.children = children }
  func output() -> String {
    children.map { $0.output() }.filter { !$0.isEmpty }.joined(separator: ",")
  }
}

private func quote(_ s: String) -> String {
  var result = "\""
  for c in s.unicodeScalars {
    switch c.value {
    case 34, 92:
      result += "\\"
      result.unicodeScalars.append(c)
    case 10: result += "\\n"
    case 0...31: result += " "
    default: result.unicodeScalars.append(c)
    }
  }
  return result + "\""
}
struct Element: Primitive {
  let kind: String
  var value = ""
  var children: (any View)?
  var action: (() -> Void)?
  init(
    _ kind: String, _ value: String = "", _ children: (any View)? = nil,
    _ action: (() -> Void)? = nil
  ) {
    self.kind = kind
    self.value = value
    self.children = children
    self.action = action
  }
  func output() -> String {
    var id = -1
    if let action {
      id = actions.count
      actions.append(action)
    }
    return "[\(quote(kind)),\(quote(value)),\(id),[\(children?.output() ?? "")]]"
  }
}
func Text(_ s: String) -> Element { Element("text", s) }
func Spacer(minLength: Double = 0) -> Element { Element("space", String(minLength)) }
func Divider() -> Element { Element("divider") }
func Button(_ title: String, action: @escaping () -> Void) -> Element {
  Element("button", title, nil, action)
}
func Button(action: @escaping () -> Void, @ViewBuilder label: () -> Group) -> Element {
  Element("button", "", label(), action)
}
func Toggle(_ title: String, isOn: State<Bool>) -> Element {
  Element(isOn.wrappedValue ? "on" : "off", title, nil) { isOn.wrappedValue.toggle() }
}
enum HorizontalAlignment: String { case leading, center, trailing }
func VStack(
  alignment: HorizontalAlignment = .center, spacing: Double = 8, @ViewBuilder content: () -> Group
) -> Element {
  Element("v", "\(alignment.rawValue) \(spacing)", content())
}
func HStack(spacing: Double = 8, @ViewBuilder content: () -> Group) -> Element {
  Element("h", String(spacing), content())
}
func ZStack(@ViewBuilder content: () -> Group) -> Element { Element("z", "", content()) }
func ScrollView(@ViewBuilder content: () -> Group) -> Element { Element("scroll", "", content()) }
func ForEach<R: RandomAccessCollection, ID: Hashable>(
  _ data: R, id: KeyPath<R.Element, ID>, @ViewBuilder content: (R.Element) -> Group
) -> Group {
  Group(data.map(content))
}
enum Color: String {
  case red, orange, yellow, green, mint, teal, cyan, blue, indigo, purple, pink, brown, white,
    black, gray, clear, primary, secondary
}
enum Font: String {
  case largeTitle, title, title2, title3, headline, body, callout, subheadline, footnote, caption,
    caption2
  enum Weight: String { case regular, medium, semibold, bold, heavy, black }
  struct Size {
    let size: Double
    let weight: Weight
  }
}
extension Font.Size {
  static func system(size: Double, weight: Font.Weight = .regular) -> Font.Size {
    Font.Size(size: size, weight: weight)
  }
}
extension View {
  func padding(_ amount: Double = 16) -> Element { Element("padding", String(amount), self) }
  func background(_ c: Color) -> Element { Element("background", c.rawValue, self) }
  func foregroundStyle(_ c: Color) -> Element { Element("color", c.rawValue, self) }
  func foregroundColor(_ c: Color) -> Element { foregroundStyle(c) }
  func cornerRadius(_ r: Double) -> Element { Element("radius", String(r), self) }
  func opacity(_ a: Double) -> Element { Element("opacity", String(a), self) }
  func font(_ f: Font) -> Element { Element("font", f.rawValue, self) }
  func font(_ f: Font.Size) -> Element {
    Element("size", String(f.size), self).fontWeight(f.weight)
  }
  func fontWeight(_ w: Font.Weight) -> Element { Element("weight", w.rawValue, self) }
  func bold() -> Element { fontWeight(.bold) }
  func frame(width: Double? = nil, height: Double? = nil) -> Element {
    Element("frame", "\(width ?? -1) \(height ?? -1)", self)
  }
  func frame(maxWidth: Double) -> Element {
    Element("wide", maxWidth.isInfinite ? "" : String(maxWidth), self)
  }
  func disabled(_ flag: Bool) -> Element { Element("disabled", String(flag), self) }
}
func start<A: App>(_ app: A) {
  let root = app.body.root
  render = {
    actions.removeAll()
    print("UI:[" + root.output() + "]")
  }
  render()
}
@_cdecl("tap") public func tap(_ i: Int32) {
  if actions.indices.contains(Int(i)) {
    actions[Int(i)]()
    render()
  }
}
