import FoundationEssentials

func controlTitle(_ label: any View, depth:Int=0, evaluateBody:Bool=true) -> String {
  if depth>16{return ""}
  if let group = label as? Group {
    for child in group.children {
      let text = controlTitle(child,depth:depth+1,evaluateBody:evaluateBody)
      if !text.isEmpty { return text }
    }
  }
  if let element = label as? PocketElement {
    if element.kind == .text { return element.value }
    if let children = element.children { return controlTitle(children,depth:depth+1,evaluateBody:evaluateBody) }
  }
  if evaluateBody && !(label is any Primitive) {
    // Evaluate a custom label only when its body is self-contained.
    for field in Mirror(reflecting:label).children where field.value is Slot{return ""}
    return controlTitle(label.body,depth:depth+1)
  }
  return ""
}
struct SymbolVariants: Hashable {
  let suffix: String
  static let none = Self(suffix: "")
  static let fill = Self(suffix: ".fill")
  static let circle = Self(suffix: ".circle")
  static let square = Self(suffix: ".square")
  var fill: Self { Self(suffix: suffix + ".fill") }
}
enum EditMode {
  case inactive, transient, active
  var isEditing: Bool { self != .inactive }
}
struct Gradient: Hashable {
  struct Stop: Hashable {
    var color: Color
    var location: CGFloat
  }
  var stops: [Stop]
  var colors: [Color] { stops.map(\.color) }
  init(stops: [Stop]) { self.stops = stops }
  init(colors: [Color]) {
    let divisor = Double(max(1, colors.count - 1))
    self.init(stops: colors.enumerated().map { Stop(color: $1, location: Double($0) / divisor) })
  }
  var fields: String { stops.map { "\($0.color.rawValue)@\($0.location)" }.joined(separator: " ") }
}
private struct UnavailableLabelStyle: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    VStack(spacing: 12) {
      configuration.icon.font(.system(size: 48)).foregroundStyle(.secondary)
      configuration.title
    }
  }
}
struct ContentUnavailableView: View {
  let label, description, actions: Group
  static var search: Self {
    Self(
      "No Results", systemImage: "magnifyingglass",
      description: Text("Check the spelling or try a new search."))
  }
  static func search(text: String) -> Self {
    Self(
      "No Results for “\(text)”", systemImage: "magnifyingglass",
      description: Text("Check the spelling or try a new search."))
  }
  init(
    @ViewBuilder label: () -> Group, @ViewBuilder description: () -> Group = { Group([]) },
    @ViewBuilder actions: () -> Group = { Group([]) }
  ) {
    self.label = label()
    self.description = description()
    self.actions = actions()
  }
  init(_ title: String, systemImage: String, description: PocketElement? = nil) {
    self.init(
      label: { Label(title, systemImage: systemImage) },
      description: { if let description { description } })
  }
  var body: some View {
    VStack(spacing: 6) {
      label.labelStyle(UnavailableLabelStyle()).font(.title2).bold()
      description.font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
      actions
    }.padding().frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
enum ListStyle: String { case automatic, inset, insetGrouped, plain, grouped, sidebar }
struct ListSectionSpacing{
  fileprivate let points:CGFloat
  static let compact=Self(points:8),`default`=Self(points:14)
  static func custom(_ length:CGFloat)->Self{Self(points:max(0,length))}
}
func InsetListStyle() -> ListStyle { .inset }
func InsetGroupedListStyle() -> ListStyle { .insetGrouped }
func GroupedListStyle() -> ListStyle { .grouped }
func PlainListStyle() -> ListStyle { .plain }
enum PreviewLayout {
  case device, sizeThatFits
  case fixed(width: Double, height: Double)
}
struct SafeAreaRegions: OptionSet {
  let rawValue: Int
  static let container = Self(rawValue: 1), keyboard = Self(rawValue: 2)
  static let all: Self = [.container, .keyboard]
}

extension Binding {
  func animation(_ animation: Animation? = .default) -> Binding<T> {
    Binding(
      get: { wrappedValue }, set: { value in withAnimation(animation) { wrappedValue = value } })
  }
}

extension Binding where T: Collection {
  var count: Int { wrappedValue.count }
  var isEmpty: Bool { wrappedValue.isEmpty }
}
extension Binding where T: MutableCollection {
  subscript(position: T.Index) -> Binding<T.Element> {
    let initial=wrappedValue[position]
    return Binding<T.Element>(get: {
      let current=wrappedValue
      return current.indices.contains(position) ? current[position]:initial
    }, set: {
      guard wrappedValue.indices.contains(position) else{return}
      wrappedValue[position]=$0
    })
  }
}
extension Binding:Identifiable where T:Identifiable{
  var id:T.ID{wrappedValue.id}
}
extension Binding:Sequence,Collection,BidirectionalCollection,RandomAccessCollection
  where T:MutableCollection & RandomAccessCollection {
  typealias Index=T.Index
  typealias Element=Binding<T.Element>
  var startIndex:Index{wrappedValue.startIndex}
  var endIndex:Index{wrappedValue.endIndex}
  func index(after i:Index)->Index{wrappedValue.index(after:i)}
  func index(before i:Index)->Index{wrappedValue.index(before:i)}
  func index(_ i:Index,offsetBy n:Int)->Index{wrappedValue.index(i,offsetBy:n)}
  func distance(from start:Index,to end:Index)->Int{wrappedValue.distance(from:start,to:end)}
}
func Toggle(isOn: Binding<Bool>, @ViewBuilder label: () -> Group) -> PocketElement {
  let content=label()
  return pocketToggle(controlTitle(content),isOn,content)
}
func Slider<Value:BinaryFloatingPoint>(
  value: Binding<Value>, in range: ClosedRange<Value> = 0...1, step: Value? = nil,
  onEditingChanged:((Bool)->Void)?=nil,
  @ViewBuilder label: () -> Group
) -> PocketElement {
  Slider(value:value,in:range,step:step,onEditingChanged:onEditingChanged).accessibilityLabel(controlTitle(label()))
}
func Slider<Value:BinaryFloatingPoint,Minimum:View,Maximum:View>(
  value: Binding<Value>, in range: ClosedRange<Value> = 0...1, step: Value? = nil,
  onEditingChanged:((Bool)->Void)?=nil,
  minimumValueLabel: Minimum, maximumValueLabel: Maximum,
  @ViewBuilder label: () -> Group
) -> PocketElement {
  Slider(value:value,in:range,step:step,onEditingChanged:onEditingChanged,label:label,
    minimumValueLabel:{minimumValueLabel},maximumValueLabel:{maximumValueLabel})
}
func Slider<Value:BinaryFloatingPoint>(
  value: Binding<Value>, in range: ClosedRange<Value> = 0...1, step: Value? = nil,
  onEditingChanged:((Bool)->Void)?=nil,
  @ViewBuilder label: () -> Group, @ViewBuilder minimumValueLabel: () -> Group,
  @ViewBuilder maximumValueLabel: () -> Group
) -> PocketElement {
  HStack {
    minimumValueLabel()
    Slider(value:value,in:range,step:step,onEditingChanged:onEditingChanged,label:label)
    maximumValueLabel()
  }
}
extension DatePicker {
  init(
    selection: Binding<Date>, in range: PartialRangeThrough<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute],
    @ViewBuilder label: () -> Group
  ) {
    self.init(controlTitle(label()), selection: selection, in: range, displayedComponents: displayedComponents)
  }
  init(
    selection: Binding<Date>, in range: PartialRangeFrom<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute],
    @ViewBuilder label: () -> Group
  ) {
    self.init(controlTitle(label()), selection: selection, in: range, displayedComponents: displayedComponents)
  }
  init(
    selection: Binding<Date>, in range: ClosedRange<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute],
    @ViewBuilder label: () -> Group
  ) {
    self.init(
      controlTitle(label()), selection: selection, in: range,
      displayedComponents: displayedComponents)
  }
  init(
    selection: Binding<Date>, displayedComponents: DatePickerComponents = [.date, .hourAndMinute],
    @ViewBuilder label: () -> Group
  ) {
    self.init(controlTitle(label()), selection: selection, displayedComponents: displayedComponents)
  }
}
extension PocketElement {
  static func + (lhs: PocketElement, rhs: PocketElement) -> PocketElement {
    PocketElement(.effect, "inlineText", Group([lhs, rhs]))
  }
}
extension Image {
  func symbolVariant(_ variant: SymbolVariants) -> Image {
    var copy = self
    if !systemName.isEmpty && !systemName.hasSuffix(variant.suffix) {
      copy.systemName += variant.suffix
    }
    return copy
  }
}
extension View {
  func listSectionSpacing(_ spacing:ListSectionSpacing)->PocketElement{
    PocketElement(.effect,"sectionSpacing \(spacing.points)",self)
  }
  func listSectionSpacing(_ length:CGFloat)->PocketElement{listSectionSpacing(.custom(length))}
  func listStyle(_ style: ListStyle) -> PocketElement {
    PocketElement(.effect, "listStyle " + style.rawValue, self)
  }
  func listRowBackground(_ color: Color) -> PocketElement {
    PocketElement(.background, "row " + color.rawValue, self)
  }
  func listRowBackground<V: View>(_ background: V) -> PocketElement { self.background(background) }
  func listRowInsets(_ insets: EdgeInsets?) -> PocketElement {
    guard let e = insets else { return PocketElement(.effect, "autoInsets", self) }
    return PocketElement(.effect, "rowInsets \(e.top) \(e.trailing) \(e.bottom) \(e.leading)", self)
  }
  func previewLayout(_ value: PreviewLayout) -> Self { self }
  func previewDisplayName(_ name: String?) -> Self { self }
  func scaledToFit() -> PocketElement { PocketElement(.effect, "fit", self) }
  func scaledToFill() -> PocketElement { PocketElement(.effect, "fill", self) }
  func aspectRatio(_ ratio: CGFloat?, contentMode: ContentMode) -> PocketElement {
    PocketElement(
      .effect, (contentMode == .fit ? "fit" : "fill") + (ratio.map { " \($0)" } ?? ""), self)
  }
  func rotationEffect(_ angle: Angle, anchor: UnitPoint) -> PocketElement {
    PocketElement(.rotation, "\(angle.radians) \(anchor.x) \(anchor.y)", self)
  }
  func scaleEffect(_ amount: CGFloat, anchor: UnitPoint) -> PocketElement {
    PocketElement(.scale, "\(amount) \(anchor.x) \(anchor.y)", self)
  }
  func flipsForRightToLeftLayoutDirection(_ enabled: Bool) -> PocketElement {
    scaleEffect(x: enabled && environmentValues.layoutDirection == .rightToLeft ? -1 : 1)
  }
  func colorMultiply(_ color: Color) -> PocketElement {
    PocketElement(.effect, "multiply " + color.rawValue, self)
  }
  func hueRotation(_ angle: Angle) -> PocketElement {
    PocketElement(.effect, "hue \(angle.radians)", self)
  }
  func grayscale(_ amount: Double) -> PocketElement {
    PocketElement(.effect, "grayscale \(amount)", self)
  }
  func ignoresSafeArea(_ regions: SafeAreaRegions = .all, edges: Edge.Set = .all) -> PocketElement {
    PocketElement(.safeArea, regions.contains(.container) ? String(edges.rawValue) : "0", self)
  }
  func edgesIgnoringSafeArea(_ edges: Edge.Set) -> PocketElement {
    ignoresSafeArea(.all, edges: edges)
  }
}

struct PreviewDevice:RawRepresentable,ExpressibleByStringLiteral {
  let rawValue:String
  init(rawValue:String){self.rawValue=rawValue}
  init(stringLiteral value:String){self.init(rawValue:value)}
}
extension View {
  func previewDevice(_ device:PreviewDevice?)->Self{self}
  func drawingGroup(opaque:Bool=false,colorMode:ColorRenderingMode = .nonLinear)->PocketElement{
    PocketElement(.effect,"drawingGroup "+(opaque ? "opaque":"transparent"),self)
  }
  func scaleEffect(_ size:CGSize,anchor:UnitPoint = .center)->PocketElement{
    PocketElement(.scale,"\(size.width) \(anchor.x) \(anchor.y) \(size.height)",self)
  }
  func scaleEffect(x:CGFloat=1,y:CGFloat=1,anchor:UnitPoint = .center)->PocketElement{
    scaleEffect(CGSize(width:x,height:y),anchor:anchor)
  }
  @_disfavoredOverload func frame(minWidth:CGFloat?=nil,idealWidth:CGFloat?=nil,maxWidth:CGFloat?=nil,
      minHeight:CGFloat?=nil,idealHeight:CGFloat?=nil,maxHeight:CGFloat?=nil,
      alignment:Alignment = .center)->PocketElement{
    // Equal bounds are a fixed dimension. Keep the other axis flexible
    // without making an entire stack expand for a one-point rule.
    if let height=minHeight,height==maxHeight,height.isFinite {
      if let width=minWidth,width==maxWidth{return frame(width:width,height:height,alignment:alignment)}
      let fixed=frame(height:height,alignment:alignment)
      if let width=maxWidth{return fixed.frame(maxWidth:width,alignment:alignment)}
      return fixed
    }
    let base=PocketElement(.minimum,"\(minHeight ?? 0) \(minWidth ?? 0) \(alignment.rawValue)",self)
    if let height=maxHeight {return base.frame(maxWidth:maxWidth ?? .infinity,maxHeight:height,alignment:alignment)}
    if let width=maxWidth {return base.frame(maxWidth:width,alignment:alignment)}
    return base
  }
}

extension View{
  func rotation3DEffect(_ angle:Angle,axis:(x:CGFloat,y:CGFloat,z:CGFloat),
      anchor:UnitPoint = .center,anchorZ:CGFloat=0,perspective:CGFloat=1)->PocketElement{
    PocketElement(.effect,"rotate3D \(axis.x) \(axis.y) \(axis.z) \(angle.radians) \(anchor.x) \(anchor.y) \(anchorZ) \(perspective)",self)
  }
}
