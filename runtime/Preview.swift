import WASILibc
import struct FoundationEssentials.Date

// Swift → Rust ABI. One contiguous preorder traversal per transaction.
// Each record carries kind, parent index, structural identity (two words),
// action slot, UTF-8 byte count and a zero-padded payload.
private var words: [UInt32] = []
private var count: UInt32 = 0
private var actions: [(Event) -> Void] = []
private var render: () -> Void = {}
private var previous: [UInt64: AnyObject] = [:]
private var mounted: [UInt64: AnyObject] = [:]
private var measurements: [UInt64: CGSize] = [:]
private var measured: [UInt64: CGSize] = [:]
private(set) var viewport = CGSize(width: 390, height: 783)
private var timestamp: Double = 0
private(set) var input = [UInt8]()
private(set) var inputText = ""

// An ImageRenderer result is a snapshot. Keeping the original words avoids
// rebuilding the Swift subtree and encoding the same paths, text and chart
// series on every update of its parent. Never retain closures or action IDs.
final class ImageRecording {
  private static var retainedWords=0
  private let key:UInt64
  private let base,length:UInt32
  private let records:[UInt32]
  private let parents:[Int]
  private init?(from offset:Int,base:UInt32,key:UInt64){
    let size=words.count-offset
    // Bound the extra storage per image and across the preview. Larger
    // images still render normally. Free space when a CGImage drops.
    guard size>0,size<=262144,Self.retainedWords+size<=2097152 else{return nil}
    var indices=[Int](),i=offset
    while i<words.count {
      guard i+6<=words.count,words[i+4]==0 else{return nil}
      indices.append(i-offset+1)
      i+=6+(Int(words[i+5])+3)/4
    }
    guard i==words.count,indices.count==Int(count-base) else{return nil}
    self.key=key
    self.base=base
    self.length=count-base
    self.parents=indices
    self.records=Array(words[offset...])
    Self.retainedWords+=size
  }
  deinit {Self.retainedWords-=records.count}
  static func emit(_ image:CGImage,_ parent:UInt32,_ key:UInt64){
    if symbolCapture==nil,let snapshot=image.recording,snapshot.key==key {
      let start=words.count
      words.append(contentsOf:snapshot.records)
      // Parent indices are local to the current preorder traversal.
      // Siblings before this image can appear or disappear independently.
      for offset in snapshot.parents {
        let old=snapshot.records[offset]
        words[start+offset]=old<=snapshot.base ? parent:count+(old-snapshot.base)
      }
      count+=snapshot.length
      return
    }
    let start=words.count,base=count,slots=actions.count
    image.content.emit(parent,key)
    // GeometryReader and other measured views must still handle their
    // first and subsequent layout callbacks from the host.
    if symbolCapture==nil,actions.count==slots,image.recording==nil {
      image.recording=ImageRecording(from:start,base:base,key:key)
    }
  }
}

@inline(__always) func path(_ parent: UInt64, _ slot: UInt64) -> UInt64 {
  // Mix both halves even on wasm32, where Swift's native Int is 32 bits.
  var x = parent &+ 0x9e37_79b9_7f4a_7c15 &+ slot
  x = (x ^ (x >> 30)) &* 0xbf58_476d_1ce4_e5b9
  x = (x ^ (x >> 27)) &* 0x94d0_49bb_1331_11eb
  return x ^ (x >> 31)
}

protocol Slot { func attach(_ key: UInt64) }
private final class Box<T> {
  var value: T
  init(_ initial: T) { value = initial }
}
@propertyWrapper final class State<T>: Slot {
  private var box: Box<T>
  init(wrappedValue: T) { box = Box(wrappedValue) }
  init(initialValue: T) { box = Box(initialValue) }
  var wrappedValue: T {
    get { box.value }
    set { box.value = newValue }
  }
  var projectedValue: Binding<T> {
    Binding(get: { self.wrappedValue }, set: { self.wrappedValue = $0 })
  }
  func attach(_ key: UInt64) {
    if let existing = previous[key] as? Box<T> { box = existing }
    mounted[key] = box
  }
}
// Keep the optional default in a constrained extension. A designated init()
// here would also be selected for nonoptional @State set in the view's init.
extension State where T: ExpressibleByNilLiteral {
  convenience init() { self.init(initialValue:nil) }
}
@dynamicMemberLookup @propertyWrapper struct Binding<T> {
  typealias Value=T
  private let read: () -> T
  private let write: (T) -> Void
  init(get: @escaping () -> T, set: @escaping (T) -> Void) {
    read = get
    write = set
  }
  init(projectedValue: Binding<T>) { self = projectedValue }
  var wrappedValue: T {
    get { read() }
    nonmutating set { write(newValue) }
  }
  var projectedValue: Binding<T> { self }
  subscript<Value>(dynamicMember key: WritableKeyPath<T, Value>) -> Binding<Value> {
    Binding<Value>(get: { wrappedValue[keyPath: key] }, set: { wrappedValue[keyPath: key] = $0 })
  }
  static func constant(_ value: T) -> Self { Self(get: { value }, set: { _ in }) }
}

@MainActor @preconcurrency protocol App {
  associatedtype Body: Scene
  @SceneBuilder var body: Body { get }
}
// The App entry point drives the preview. Legacy design-time providers stay
// type checked but are never instantiated during application startup.
@MainActor @preconcurrency protocol PreviewProvider {
  associatedtype Previews: View
  @ViewBuilder static var previews: Previews { get }
}
typealias LocalizedStringResource = String
protocol Scene { var root: any View { get } }
struct WindowGroup: Scene {
  let root: any View
  init(@ViewBuilder content: () -> Group) { root = content() }
  init(id:String, @ViewBuilder content: () -> Group) { root = content() }
  init(_ title: String, id: String? = nil, @ViewBuilder content: () -> Group) { root = content() }
}
@MainActor @preconcurrency protocol View {
  associatedtype Body: View
  @ViewBuilder var body: Body { get }
  func emit(_ parent: UInt32, _ key: UInt64)
}
extension View {
  func emit(_ parent: UInt32, _ key: UInt64) {
    let scope = path(key, UInt64(UInt(bitPattern: ObjectIdentifier(Self.self))))
    // A first child's retained controller must never replace slot zero
    // (often the very @State driving a TabView's selection).
    let child=path(scope,.max)
    if let bound=bindProperties(self,scope){bound.body.emit(parent,child);return}
    let identity=path(scope,.max-1)
    if let saved=previous[identity] as? RetainedBody,saved.matches(self){
      mounted[identity]=saved
      saved.content.emit(parent,child)
      return
    }
    let created=PublishedActivity.created,reads=PublishedActivity.reads
    let content=body
    if created != PublishedActivity.created,reads == PublishedActivity.reads,
       let retained=RetainedBody(self,content:content){
      mounted[identity]=retained
    }
    content.emit(parent,child)
  }
}
protocol Primitive: View where Body == Never {}
extension Primitive { var body: Never { fatalError() } }
extension Optional: View, Primitive where Wrapped: View {
  func emit(_ parent: UInt32,_ key: UInt64) { self?.emit(parent,key) }
}
extension Never: View {
  var body: Never { return fatalError() }
  func emit(_ parent: UInt32, _ key: UInt64) { fatalError() }
}

@resultBuilder enum ViewBuilder {
  static func buildBlock(_ views: any View...) -> Group { Group(views) }
  // Keep concrete single-view builders such as Center == EmptyView usable.
  @_disfavoredOverload static func buildBlock<V: View>(_ view: V) -> V { view }
  // A library can require a typed tuple so it can select the placeholder
  // or content at a later time. Normal stacks still use the Group above.
  @_disfavoredOverload static func buildBlock<A: View,B: View,each V: View>(
    _ first: A, _ second: B, _ rest: repeat each V
  ) -> TupleView<(A,B,repeat each V)> {
    TupleView((first,second,repeat each rest))
  }
  static func buildEither(first: Group) -> Group { Group([first], keys: [1], scrollIDs:false) }
  static func buildEither(second: Group) -> Group { Group([second], keys: [2], scrollIDs:false) }
  static func buildOptional(_ v: Group?) -> Group { v ?? Group([]) }
  static func buildArray(_ items: [Group]) -> Group { Group(items) }
}
struct TupleView<T>: Primitive {
  let value:T
  init(_ value:T){self.value=value}
  func emit(_ parent:UInt32,_ key:UInt64){
    for (index,field) in Mirror(reflecting:value).children.enumerated(){
      (field.value as? any View)?.emit(parent,path(key,UInt64(index)))
    }
  }
}
struct Group: Primitive {
  let children: [any View]
  let keys: [UInt64]?
  private let scrollIDs:Bool
  let scrollValue: ((Int) -> AnyHashable)?
  init(_ children: [any View], keys: [UInt64]? = nil, scrollIDs:Bool=true,
       scrollValue: ((Int) -> AnyHashable)? = nil) {
    self.children = children
    self.keys = keys
    self.scrollIDs = scrollIDs
    self.scrollValue = scrollValue
  }
  init(@ViewBuilder content: () -> Group) { self = content() }
  // Group and ForEach do not introduce a stack. Each row keeps its own
  // proposal, identity and transform, even with a modifier on the group.
  private func applying(_ modifier: (any View) -> PocketElement) -> Group {
    Group(children.map { child -> any View in
      if let nested=child as? Group { return nested.applying(modifier) }
      return modifier(child)
    },keys:keys,scrollIDs:scrollIDs,scrollValue:scrollValue)
  }
  func offset(x:CGFloat=0,y:CGFloat=0)->Group {applying{PocketElement(.offset,"\(x) \(y)",$0)}}
  func opacity(_ amount:Double)->Group {applying{PocketElement(.opacity,String(amount),$0)}}
  func padding(_ amount:Double=16)->Group {applying{$0.padding(amount)}}
  func padding(_ edges:Edge.Set,_ length:CGFloat=16)->Group {applying{$0.padding(edges,length)}}
  func padding(_ insets:EdgeInsets)->Group {applying{$0.padding(insets)}}
  func emit(_ parent: UInt32, _ key: UInt64) {
    if inScrollReader,scrollIDs,let keys {
      for i in children.indices {
        scrollItem(keys[i], children[i], scrollValue?(i)).emit(parent,path(key,keys[i]))
      }
    } else {
      for i in children.indices { children[i].emit(parent, path(key, keys?[i] ?? UInt64(i))) }
    }
  }
}
struct Event {
  let phase: Int32
  let x, y, startX, startY: Double
  var velocity:CGSize = .zero
}
enum Kind: UInt32 {
  case text = 1
  case button, toggle, v, h, z, scroll, space, divider, padding
  case background, color, radius, wide, frame, opacity, font, disabled, size, weight
  case field, editor, slider, progress, secure, picker, page, list, sheet, geometry
  case canvas, shape, image, flexible, navigation, buttonStyle, offset, rotation, scale, clipped
  case hit, accessibility, gesture, timeline, lineLimit, hidden, tap, safeArea, contentShape, shadow
  case uiHost, uiLayer, scene3D, shader, photoPicker, photo, locationRequest
  case tint, minimum, textAlign, grid, gradient, tabs, tabPage, tabBar, preference, asset, submit,
    motion, focus
  case segments, dateField, spinner, decorated, decoration, clipShape, border
  case toolbar, menu, dialogAnchor
  case formattedField, inputOptions, inlinePicker, section, sectionHeader, sectionFooter
  case textStyle, fitting, candidate, effect, wheel, request, resign
  case map, pager, pageDots, chart, swipeRow, document, probe
}
struct PocketElement: Primitive {
  init(_ image:Image){self.init(.effect,"inlineImage",image)}
  let kind: Kind
  var value: String
  var children: (any View)?
  var scopedLabel:ScopedLabel?
  var action: ((Event) -> Void)?
  init(
    _ kind: Kind, _ value: String = "", _ children: (any View)? = nil,
    _ action: ((Event) -> Void)? = nil
  ) {
    self.kind = kind
    self.value = value
    self.children = children
    self.action = action
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let scopedLabel,scopedLabel.scope != environmentValues.translationScope || scopedLabel.revision != translationRevision {
      var resolved=self
      resolved.value=scopedLabel.phrase.localized(prefix:scopedLabel.prefix)
      resolved.scopedLabel=nil
      resolved.emit(parent,key)
      return
    }
    if let capture=symbolCapture{capture.record(self,key);return}
    if (kind == .asset || kind == .image || kind == .photo) && !environmentValues.redactionReasons.isEmpty {
      let reasons=environmentValues.redactionReasons
      environmentValues.redactionReasons=[]
      defer{environmentValues.redactionReasons=reasons}
      PocketElement(.effect,"redacted image",self).emit(parent,key)
      return
    }
    if kind == .text && !environmentValues.redactionReasons.isEmpty && !value.isEmpty {
      // Preserve line breaks and an approximate typographic width without
      // copying the label to a hidden DOM node or an accessibility name.
      let mask=value.prefix(1024).map{$0.isWhitespace ? $0:"0"}
      let reasons=environmentValues.redactionReasons
      environmentValues.redactionReasons=[]
      defer{environmentValues.redactionReasons=reasons}
      PocketElement(.effect,"redacted text",Text(verbatim:String(mask))).emit(parent,key)
      return
    }
    if kind == .z && insideList,let link=NavigationLink.rowLink(children){
      link.buttonStyle(.plain).emit(parent,key)
      return
    }
    if kind == .button && styledButton(self,parent,key){return}
    if kind == .toggle && styledToggle(self,parent,key){return}
    if kind == .disabled && value=="true" && environmentValues.isEnabled{
      environmentValues.isEnabled=false
      defer{environmentValues.isEnabled=true}
      emitRecord(parent,key,nil)
      return
    }
    if (kind == .progress || kind == .spinner) && styledProgress(self,parent,key){return}
    if kind == .h && styledLabel(self,parent,key){return}
    if (kind == .field || kind == .secure || kind == .formattedField) && styledField(self,parent,key){return}
    if kind == .clipShape,let clip=children as? MeasuredClip{
      clip.emit(parent,key)
      return
    }
    emitRecord(parent, key, nil)
  }
  fileprivate func emitRecord(_ parent: UInt32, _ key: UInt64, _ binary: [UInt32]?) {
    count += 1
    let index = count
    // The high bit describes this element's effective layout direction.
    // Sheets mounted at the window root keep their SwiftUI environment.
    words.append(kind.rawValue | (environmentValues.layoutDirection == .rightToLeft ? 0x8000_0000:0))
    words.append(parent)
    words.append(UInt32(truncatingIfNeeded: key))
    words.append(UInt32(truncatingIfNeeded: key >> 32))
    if let action {
      let dismissal = environmentValues.dismiss
      if let close = dismissChoice, kind == .button || kind == .toggle || kind == .inlinePicker || kind == .segments {
        actions.append { event in
          withDismissal(dismissal) { action(event) }
          if event.phase != 20 { close() }
        }
      } else if dismissal.action != nil {
        actions.append { event in withDismissal(dismissal) { action(event) } }
      } else {
        actions.append(action)
      }
      words.append(UInt32(actions.count))
    } else {
      words.append(0)
    }
    if let binary {
      words.append(UInt32(binary.count * 4))
      words.append(contentsOf: binary)
      children?.emit(index,path(key,UInt64(kind.rawValue)))
      return
    }
    let value: String
    if (kind == .clipShape || kind == .shape) && self.value.hasPrefix("relative") {
      value = environmentValues.relativeShape + self.value.dropFirst(8)
    } else if kind == .list, self.value.isEmpty, let background=UITableView.appearance().backgroundColor {
      value=Color(background).rawValue
    } else {
      value = self.value
    }
    let size = value.utf8.count
    words.append(UInt32(size))
    if size > 0 {
      let offset = words.count * 4
      words.append(contentsOf: repeatElement(0, count: (size + 3) / 4))
      words.withUnsafeMutableBytes { buffer in
        buffer[offset...].copyBytes(from: value.utf8)
      }
    }
    guard let children else{return}
    let childKey=path(key, UInt64(kind.rawValue))
    if kind == .list {
      let was=insideList
      insideList=true
      children.emit(index,childKey)
      insideList=was
    } else if kind == .h || kind == .v || kind == .z {
      let outer=enclosingStack
      enclosingStack=(kind,value)
      children.emit(index,childKey)
      enclosingStack=outer
    } else {
      children.emit(index,childKey)
    }
  }
}
typealias Text=PocketElement
struct ColorPicker: View {
  private let label: Group
  private let selection: Binding<Color>
  private let opacity: Bool
  init(selection: Binding<Color>, supportsOpacity: Bool = true, @ViewBuilder label: () -> Group) {
    self.selection = selection
    self.opacity = supportsOpacity
    self.label = label()
  }
  init(_ title: String, selection: Binding<Color>, supportsOpacity: Bool = true) {
    self.init(selection: selection, supportsOpacity: supportsOpacity) { Text(title) }
  }
  var body: some View {
    let data = "colorPicker \(selection.wrappedValue.rgba) \(opacity ? 1 : 0)\0" + controlTitle(label)
    return HStack {
      label
      Spacer()
      PocketElement(.effect, data) { event in
        guard let rgba = UInt32(exactly: event.x) else { return }
        func channel(_ shift: Int) -> Double { Double((rgba >> shift) & 255) / 255 }
        selection.wrappedValue = Color(red: channel(24), green: channel(16), blue: channel(8),
          opacity: opacity ? channel(0) : 1)
      }
    }
  }
}
extension PocketElement {
  @_disfavoredOverload init(_ s:String){ self.init(.text,localizedTitle(s)) }
  init(verbatim value:String){ self.init(.text,value) }
}
func Spacer(minLength:Double?=nil)->PocketElement{
  PocketElement(.space,minLength.map{String($0)} ?? "auto")
}
func Divider() -> PocketElement { PocketElement(.divider) }
func Button(_ title: String, action: @escaping () -> Void) -> PocketElement {
  var button=PocketElement(.button, localizedTitle(title)) { _ in action() }
  if hasScopedTranslations{button.preserveLabel(LocalizedStringKey(title).phrase)}
  return button
}
func Button(action: @escaping () -> Void, @ViewBuilder label: () -> Group) -> PocketElement {
  PocketElement(.button, "", label()) { _ in action() }
}
func Toggle(_ title: String, isOn: Binding<Bool>) -> PocketElement {
  pocketToggle(localizedTitle(title),isOn)
}
enum HorizontalAlignment: String { case leading, center, trailing }
func VStack(
  alignment: HorizontalAlignment = .center, spacing: Double? = nil,
  @ViewBuilder content: () -> Group
) -> PocketElement {
  let body=content()
  let gap=spacing ?? defaultSpacing(body)
  return PocketElement(.v, "\(alignment.rawValue) \(gap)", body)
}
private func defaultSpacing(_ body:Group)->Double {
  guard body.children.count >= 3 else{return 8}
  var spaces=0
  for child in body.children where (child as? PocketElement)?.kind == .space {
    spaces += 1
    if spaces >= 2 {return 0}
  }
  return 8
}
func HStack(
  alignment: VerticalAlignment = .center, spacing: Double? = nil, @ViewBuilder content: () -> Group
) -> PocketElement {
  let body=content()
  // A row of adjacent single-line labels can tighten its default gaps.
  // Explicit spacing and stacks containing controls keep their proposal.
  let inline=spacing==nil && body.children.count>=4
    && (body.children.first as? PocketElement)?.kind == .space
    && (body.children.last as? PocketElement)?.kind == .space
    && body.children.dropFirst().dropLast().allSatisfy { view in
      var item=view as? PocketElement
      while let wrapper=item, [.color,.weight,.font,.opacity].contains(wrapper.kind){
        item=wrapper.children as? PocketElement
      }
      return item?.kind == .text
    }
  let gaps=spacing==nil && defaultSpacing(body)==0
  return PocketElement(.h, "\(spacing ?? 8) \(alignment.rawValue)"+(inline ? " inline":gaps ? " auto":""), body)
}
enum Alignment: String {
  case center, top, bottom, leading, trailing, topLeading, topTrailing, bottomLeading,
    bottomTrailing
}
func ZStack(alignment: Alignment = .center, @ViewBuilder content: () -> Group) -> PocketElement {
  PocketElement(.z, alignment.rawValue, content())
}
func ScrollView(
  _ axes: Axis.Set = .vertical, showsIndicators: Bool = true, @ViewBuilder content: () -> Group
) -> PocketElement {
  PocketElement(.scroll, "\(axes.rawValue) \(showsIndicators ? 1:0)", content())
}
// Passing a method reference as content does not apply the result builder
// to its return value. Preserve the keyed collection path for these rows.
@_disfavoredOverload
func ForEach<R:RandomAccessCollection,ID:Hashable,Content:View>(
  _ data:R,id:KeyPath<R.Element,ID>,content:(R.Element)->Content
)->Group{
  ForEach(data,id:id){item in Group([content(item)])}
}
func ForEach<R: RandomAccessCollection, ID: Hashable>(
  _ data: R, id: KeyPath<R.Element, ID>, @ViewBuilder content: (R.Element) -> Group
) -> Group {
  var keys = [UInt64]()
  var children = [any View]()
  keys.reserveCapacity(data.count)
  children.reserveCapacity(data.count)
  for item in data {
    let value = item[keyPath: id]
    keys.append((value as? Int).map { UInt64(bitPattern: Int64($0)) } ?? stableHash(value))
    let row = content(item)
    if collectingOptions {
      children.append(PickerTag(content: row, value: value))
    } else {
      children.append(row)
    }
  }
  // Keep a lookup instead of allocating a second array of boxed IDs. It
  // is only needed inside a scroll reader with a position binding.
  return Group(children, keys: keys, scrollValue: { offset in
    let index = data.index(data.startIndex, offsetBy: offset)
    return AnyHashable(data[index][keyPath: id])
  })
}
func stableHash<T: Hashable>(_ value: T) -> UInt64 {
  var a = Hasher()
  var b = Hasher()
  a.combine(value)
  b.combine(1)
  b.combine(value)
  return UInt64(UInt32(truncatingIfNeeded: a.finalize())) << 32
    | UInt64(UInt32(truncatingIfNeeded: b.finalize()))
}
// Stream range rows straight into the frame rather than retaining a second
// collection of boxed views and keys. General collections still use Group.
struct RangeRows: Primitive {
  let data: Range<Int>
  let id: KeyPath<Int, Int>
  let positional: Bool
  let content: (Int) -> Group
  func padding(_ amount:Double=16)->Self {
    Self(data:data,id:id,positional:positional,content:{i in content(i).padding(amount)})
  }
  func padding(_ edges:Edge.Set,_ length:CGFloat=16)->Self {
    Self(data:data,id:id,positional:positional,content:{i in content(i).padding(edges,length)})
  }
  func padding(_ insets:EdgeInsets)->Self {
    Self(data:data,id:id,positional:positional,content:{i in content(i).padding(insets)})
  }
  func opacity(_ amount:Double)->Self {
    Self(data:data,id:id,positional:positional,content:{i in content(i).opacity(amount)})
  }
  func offset(x:CGFloat=0,y:CGFloat=0)->Self {
    Self(data:data,id:id,positional:positional,content:{i in content(i).offset(x:x,y:y)})
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let identity = id == \.self
    for i in data {
      let index = identity ? i : i[keyPath: id]
      let slot=UInt64(bitPattern:Int64(index))
      if inScrollReader {
        scrollItem(slot, content(i), AnyHashable(index)).emit(parent,path(key,slot))
      } else {content(i).emit(parent,path(key,slot))}
    }
  }
}
func ForEach(
  _ data: Range<Int>, id: KeyPath<Int, Int>? = nil,
  @ViewBuilder content: @escaping (Int) -> Group
) -> RangeRows {
  RangeRows(data: data, id: id ?? \.self, positional: id == nil, content: content)
}
extension View {
  func id<T: Hashable>(_ id: T) -> Group {
    Group([self], keys: [scrollIndex(id)], scrollValue: { _ in AnyHashable(id) })
  }
}
struct Color: Hashable,CustomStringConvertible {
  private(set) var patternName:String?
  var description:String{patternName ?? rawValue}
  private var zeroOpacity = false
  // Keep both variants even when Color is stored in @State. Resolution takes
  // place at emission, so Canvas, shapes, gradients and Text share the palette.
  private let light, dark: UInt32
  private let lightStyle, darkStyle: String
  var rgba: UInt32 { environmentValues.colorScheme == .dark ? dark : light }
  func rgba(for style:UIUserInterfaceStyle)->UInt32{style == .dark ? dark:light}
  struct Resolved:ShapeStyle,Hashable{
    let red,green,blue,opacity:Float
    func paint(_ shape:String)->PocketElement{
      Color(red:Double(red),green:Double(green),blue:Double(blue),opacity:Double(opacity)).paint(shape)
    }
  }
  func resolve(in environment:EnvironmentValues)->Resolved{
    let bytes=environment.colorScheme == .dark ? dark:light
    func value(_ shift:Int)->Float{Float((bytes >> shift)&255)/255}
    return Resolved(red:value(24),green:value(16),blue:value(8),opacity:value(0))
  }
  var rawValue: String { environmentValues.colorScheme == .dark ? darkStyle : lightStyle }
  private static func css(_ value: UInt32) -> String {
    let text = String(value, radix: 16)
    return "#" + String(repeating: "0", count: 8 - text.count) + text
  }
  private init(_ value: UInt32, _ night: UInt32? = nil, tinted: Bool = false) {
    light = value
    dark = night ?? value
    lightStyle = tinted ? "tint" : Self.css(value)
    darkStyle = tinted ? "tint" : night.map(Self.css) ?? lightStyle
  }
  private static func byte(_ d: Double) -> UInt32 { UInt32((min(1, max(0, d)) * 255).rounded()) }
  enum RGBColorSpace {case sRGB,sRGBLinear,displayP3}
  init(_ colorSpace:RGBColorSpace,red:Double,green:Double,blue:Double,opacity:Double=1) {
    func gamma(_ c:Double)->Double{c<=0.0031308 ? 12.92*c : 1.055*pow(c,1/2.4)-0.055}
    func linear(_ c:Double)->Double{c<=0.04045 ? c/12.92 : pow((c+0.055)/1.055,2.4)}
    switch colorSpace {
    case .sRGB:self.init(red:red,green:green,blue:blue,opacity:opacity)
    case .sRGBLinear:self.init(red:gamma(red),green:gamma(green),blue:gamma(blue),opacity:opacity)
    case .displayP3:
      let r=linear(red),g=linear(green),b=linear(blue)
      self.init(red:gamma(1.22494*r-0.22494*g),green:gamma(1.04206*g-0.04206*r),blue:gamma(1.09827*b-0.01964*r-0.07863*g),opacity:opacity)
    }
  }
  init(red: Double, green: Double, blue: Double, opacity: Double = 1) {
    self.init(
      Self.byte(red) << 24 | Self.byte(green) << 16 | Self.byte(blue) << 8 | Self.byte(opacity))
  }
  init(white: Double, opacity: Double = 1) {
    self.init(red: white, green: white, blue: white, opacity: opacity)
  }
  init(hue: Double, saturation: Double, brightness: Double, opacity: Double = 1) {
    self.init(
      uiColor: UIColor(hue: hue, saturation: saturation, brightness: brightness, alpha: opacity))
  }
  init(uiColor: UIColor) {
    if uiColor.isDynamic{
      func rgba(_ style:UIUserInterfaceStyle)->UInt32{
        let c=uiColor.resolvedColor(with:UITraitCollection(userInterfaceStyle:style))
        return Self.byte(c.red)<<24 | Self.byte(c.green)<<16 | Self.byte(c.blue)<<8 | Self.byte(c.alpha)
      }
      self.init(rgba(.light),rgba(.dark))
    }else{
      self.init(red:uiColor.red,green:uiColor.green,blue:uiColor.blue,opacity:uiColor.alpha)
    }
    patternName=uiColor.patternName
  }
  @_disfavoredOverload init(_ color:Color){self=color}
  init(_ color: UIColor) { self.init(uiColor: color) }
  static var catalog: [String: (UInt32, UInt32)] = [:]
  init(_ name: String) {
    let values = Self.catalog[name] ?? (0, 0)
    self.init(values.0, values.1)
  }
  init(_ name: String, bundle: Any?) { self.init(name) }
  func opacity(_ value: Double) -> Color {
    func adjust(_ c: UInt32) -> UInt32 {
      (c & 0xffff_ff00) | Self.byte(Double(c & 255) / 255 * value)
    }
    var result = Color(adjust(light), adjust(dark))
    // A small positive opacity can still be an intentional tap target
    // even when the eight-bit paint rounds to clear.
    result.zeroOpacity = zeroOpacity || value <= 0
    return result
  }
  static let red = Color(0xff38_3cff, 0xff42_45ff)
  static let orange = Color(0xff8d_28ff, 0xff92_30ff)
  static let yellow = Color(0xffcc_00ff, 0xffd6_00ff)
  static let green = Color(0x34c7_59ff, 0x30d1_58ff)
  static let mint = Color(0x00c8_b3ff, 0x00da_c3ff)
  static let teal = Color(0x00c3_d0ff, 0x00d2_e0ff)
  static let cyan = Color(0x00c0_e8ff, 0x3cd3_feff)
  static let blue = Color(0x0088_ffff, 0x0091_ffff)
  static let indigo = Color(0x6155_f5ff, 0x6d7c_ffff)
  static let purple = Color(0xcb30_e0ff, 0xdc34_f3ff)
  static let pink = Color(0xff2d_55ff, 0xff37_5fff)
  static let brown = Color(0xac7f_5eff, 0xb78b_67ff)
  static let white = Color(0xffff_ffff)
  static let black = Color(0x0000_00ff)
  static let gray = Color(0x8e8e_93ff)
  static let clear = Color(0)
  static let primary = Color(0x0000_00ff, 0xffff_ffff)
  static let background = Color(0xffff_ffff, 0x0000_00ff)
  static let secondary = Color(0x3c3c_4399, 0xebeb_f599)
  static var accentColor: Color { catalog["AccentColor"] == nil ? .blue : Color("AccentColor") }
  static var tertiary: Color {primary.opacity(0.3)}
  static var quaternary: Color {primary.opacity(0.12)}
  static let tint = Color(0x0088_ffff, 0x0091_ffff, tinted: true)
  static let separator = Color(0x3c3c_434a,0x5454_5899)
  var gradient: LinearGradient {
    func lighten(_ c: UInt32) -> UInt32 {
      var result = c & 255
      for shift in [8,16,24] {
        let channel = (c >> shift) & 255
        result |= (channel + (255 - channel) / 5) << shift
      }
      return result
    }
    return LinearGradient(colors: [Color(lighten(light), lighten(dark)), self],
      startPoint: .top, endPoint: .bottom)
  }
}
extension Color: Primitive {
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let patternName{
      PocketElement(.asset,"tile\0"+patternName).emit(parent,key)
      return
    }
    let rect = Rectangle().fill(self)
    if zeroOpacity { rect.opacity(0).emit(parent, key) }
    else { rect.emit(parent, key) }
  }
}
extension View {
  func padding(_ amount: Double = 16) -> PocketElement { PocketElement(.padding, String(amount), self) }
  func background(_ c: Color) -> PocketElement { PocketElement(.background, c.rawValue, self) }
  func foregroundStyle(_ c: Color) -> PocketElement { PocketElement(.color, c.rawValue, self) }
  func foregroundColor(_ c: Color) -> PocketElement { foregroundStyle(c) }
  func cornerRadius(_ r: Double) -> PocketElement { PocketElement(.radius, String(r), self) }
  func opacity(_ a: Double) -> PocketElement { PocketElement(.opacity, String(a), self) }
  func fontWeight(_ w: Font.Weight) -> PocketElement { PocketElement(.weight, w.rawValue, self) }
  func bold() -> PocketElement { fontWeight(.bold) }
  func frame(width: Double? = nil, height: Double? = nil) -> PocketElement {
    let mask = (width == nil ? 0 : 1) + (height == nil ? 0 : 2)
    return PocketElement(.frame, "\(mask) \(width ?? -1) \(height ?? -1)", self)
  }
  func frame(maxWidth: Double) -> PocketElement {
    PocketElement(.wide, maxWidth.isInfinite ? "" : String(maxWidth), self)
  }
  func frame(maxWidth: Double = .infinity, maxHeight: Double) -> PocketElement {
    PocketElement(
      .flexible, "\(maxWidth.isInfinite ? -1 : maxWidth) \(maxHeight.isInfinite ? -1 : maxHeight)",
      self)
  }
  func disabled(_ flag: Bool) -> PocketElement { PocketElement(.disabled, String(flag), self) }
}

func SecureField(_ title: String, text: Binding<String>) -> PocketElement {
  PocketElement(.secure, title + "\0" + text.wrappedValue) { _ in text.wrappedValue = inputText }
}
func SecureField(_ title:String,text:Binding<String>,onCommit:@escaping ()->Void)->PocketElement{
  SecureField(title,text:text).onSubmit(onCommit)
}
func TextEditor(text: Binding<String>) -> PocketElement {
  PocketElement(.editor, "\0" + text.wrappedValue) { _ in text.wrappedValue = inputText }
}
func Slider<Value:BinaryFloatingPoint>(value:Binding<Value>, in range:ClosedRange<Value> = 0...1, step:Value? = nil,
            onEditingChanged:((Bool)->Void)?=nil)
  -> PocketElement
{
  PocketElement(
    .slider,
    "\(range.lowerBound) \(range.upperBound) \(step.map { String(describing:$0) } ?? "any") \(value.wrappedValue)" + (onEditingChanged == nil ? "" : " editing")
  ) { e in
    if e.phase==2 || e.phase==4 {onEditingChanged?(e.phase==2);return}
    value.wrappedValue = min(range.upperBound, max(range.lowerBound, Value(e.x)))
  }
}
func ProgressView(value: Double, total: Double = 1) -> PocketElement {
  PocketElement(.progress, "\(value) \(total)")
}
func ProgressView<V:BinaryFloatingPoint>(value:V?,total:V=1)->PocketElement{
  guard let value else{return ProgressView()}
  return ProgressView(value:Double(value),total:Double(total))
}
struct CGSize: Equatable {
  var width: Double
  var height: Double
  static let zero = CGSize(width: 0, height: 0)
}
extension CGSize {
  @_disfavoredOverload init<W:BinaryInteger,H:BinaryInteger>(width:W,height:H){
    self.init(width:Double(width),height:Double(height))
  }
}
struct EdgeInsets: Equatable {
  var top: CGFloat = 0
  var leading: CGFloat = 0
  var bottom: CGFloat = 0
  var trailing: CGFloat = 0
}
private var windowInsets = EdgeInsets()
private var deviceScheme = ColorScheme.light
private var requestedScheme: ColorScheme?
private var appliedScheme: ColorScheme?
// An active UIKit window overrides the display, while a subtree's SwiftUI
// preferredColorScheme still participates in the normal preference pass.
var windowStyleOverride:UIUserInterfaceStyle = .unspecified

@_cdecl("preferred_scheme") public func preferredScheme() -> Int32 {
  guard let scheme = appliedScheme else { return -1 }
  return scheme == .dark ? 1 : 0
}
private struct SchemePreference: Primitive {
  let content: any View
  let scheme: ColorScheme?
  func emit(_ parent: UInt32, _ key: UInt64) {
    if visibleBranch && requestedScheme == nil { requestedScheme = scheme }
    content.emit(parent,key)
  }
}
extension View {
  func preferredColorScheme(_ scheme: ColorScheme?) -> some View {
    SchemePreference(content: self, scheme: scheme)
  }
}
private func setScheme(dark: Bool) {
  deviceScheme = dark ? .dark : .light
  environmentValues.colorScheme = appliedScheme ?? deviceScheme
}
private func updateScheme() -> Bool {
  let window:ColorScheme? = windowStyleOverride == .unspecified ? nil : windowStyleOverride == .dark ? .dark:.light
  appliedScheme = requestedScheme ?? window
  let effective = appliedScheme ?? deviceScheme
  if effective == environmentValues.colorScheme { return false }
  environmentValues.colorScheme = effective
  return true
}
struct GeometryProxy {
  let size: CGSize
  let safeAreaInsets: EdgeInsets
  var requests: GeometryRequests? = nil
}
@_cdecl("configure_display") public func configureDisplay(
  _ width: Double, _ height: Double, _ top: Double, _ right: Double, _ bottom: Double,
  _ left: Double,
  _ dark: Int32, _ size: Int32, _ camera: Int32,
  _ scale: Double, _ tablet: Int32, _ orientation: Int32, _ compact: Int32,
  _ pitch:Double,_ roll:Double,_ yaw:Double,_ stream:Int32
) {
  windowInsets = EdgeInsets(top: top, leading: left, bottom: bottom, trailing: right)
  UIScreen.main.update(
    CGRect(x: 0, y: 0, width: width, height: height),
    scale: scale, tablet: tablet != 0, orientation: Int(orientation), compact: compact)
  viewport = CGSize(width: max(0, width - right - left), height: max(0, height - bottom - top))
  setScheme(dark: dark != 0)
  environmentValues.dynamicTypeSize = DynamicTypeSize.preview(Int(size))
  environmentValues.accessibilityReduceMotion = compact & 4 != 0
  let tilt=(pitch.isFinite ? pitch:0,roll.isFinite ? roll:0,yaw.isFinite ? yaw:0,stream != 0 && compact & 16 == 0)
  if previewTilt != tilt {
    previewTilt=tilt
    tiltDidChange?()
  }
  let phase:ScenePhase = compact & 16 != 0 ? .background : .active
  if phase != environmentValues.scenePhase {
    environmentValues.scenePhase=phase
    windowScenePhaseDidChange?(phase)
    applicationPhaseDidChange?(phase)
  }
  let lowPower = compact & 8 != 0
  if previewLowPowerMode != lowPower {
    previewLowPowerMode=lowPower
    powerModeDidChange?()
  }
  let disconnected = compact & 32 != 0
  if previewNetworkOffline != disconnected {
    previewNetworkOffline=disconnected
    previewNetworkChanges.send(disconnected)
  }
  cameraAvailable = camera != 0
}

// Measure the laid-out child. Unlike GeometryReader, visualEffect does not
// propose the entire available space to a fixed-size image or text label.
private struct VisualEffectContent<Output:View>:Primitive{
  let view:ModifierContent
  let make:(ModifierContent,GeometryProxy)->Output
  func emit(_ parent:UInt32,_ key:UInt64){
    let size=measurements[key] ?? viewport
    measured[key]=size
    let requests=retainObject(path(key,0xf105)){GeometryRequests()}
    requests.keys.removeAll(keepingCapacity:true)
    let body=make(view,GeometryProxy(size:size,safeAreaInsets:windowInsets,requests:requests))
    PocketElement(.effect,"visualEffect",requests.probes(Group([body]))){e in
      measurements[key]=CGSize(width:e.x,height:e.y)
    }.emit(parent,key)
  }
}
extension View {
  func onGeometryChange<T:Equatable>(for type:T.Type,of transform:@escaping(GeometryProxy)->T,action:@escaping(T)->Void)->some View{
    visualEffect{view,proxy in
      view.onChange(of:transform(proxy),initial:true){_,value in action(value)}
    }
  }
  func onGeometryChange<T:Equatable>(for type:T.Type,of transform:@escaping(GeometryProxy)->T,action:@escaping(T,T)->Void)->some View{
    visualEffect{view,proxy in
      view.onChange(of:transform(proxy),initial:true,action)
    }
  }
  func visualEffect<Output:View>(_ effect:@escaping(ModifierContent,GeometryProxy)->Output)->some View{
    VisualEffectContent(view:ModifierContent(view:self),make:effect)
  }
}
struct GeometryReader: Primitive {
  let content: (GeometryProxy) -> Group
  init(@ViewBuilder content: @escaping (GeometryProxy) -> Group) { self.content = content }
  @_disfavoredOverload init<V:View>(content:@escaping (GeometryProxy)->V){
    self.content={Group([content($0)])}
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let size = measurements[key] ?? viewport
    measured[key] = size
    let requests = retainObject(path(key, 0xf101)) { GeometryRequests() }
    requests.keys.removeAll(keepingCapacity: true)
    let body = content(GeometryProxy(size: size, safeAreaInsets: windowInsets, requests: requests))
    PocketElement(.geometry, "", requests.probes(body)) { e in
      measurements[key] = CGSize(width: e.x, height: e.y)
    }.emit(parent, key)
  }
}

var emitRequests: (() -> Void)?
var emitSpeechRequest: (() -> Void)?
var emitLiveActivities:(()->Void)?
var flushModelChanges: (() -> Void)?
private(set) var renderGeneration: UInt64 = 0
private var resign = false
private var changingFirstResponder=false
@discardableResult func resignKeyboard()->Bool {
  // A responder-chain action from a legacy editing callback targets the
  // outgoing responder. By the time this render reaches the DOM, focus
  // already belongs to the next field. Never blur that new responder.
  guard !changingFirstResponder else{return false}
  resign=true
  return true
}
func start<A: App>(_ app: A) {
  let dynamicApp = !Mirror(reflecting: app).children.isEmpty
  var root: (any View)? = dynamicApp ? nil : app.body.root
  var revision = translationRevision
  render = {
    var passes = 0
    repeat {
      passes += 1
      renderGeneration &+= 1
      actions.removeAll(keepingCapacity: true)
      words.removeAll(keepingCapacity: true)
      count = 0
      mounted.removeAll(keepingCapacity: true)
      measured.removeAll(keepingCapacity: true)
      requestedScheme = nil
      focusedScene = FocusedValues()
      if !dynamicApp && revision != translationRevision {
        // WindowGroup's own localized values are built outside View.body.
        revision = translationRevision
        root = app.body.root
      }
      (root ?? app.body.root).emit(0, 1)
      // Hosting controllers have their own state, navigation and effects.
      // Keep them in the same mount/measurement pass as the window.
      emitPresentedControllers()
      emitLiveActivities?()
      swap(&previous, &mounted)
      swap(&measurements, &measured)
      let changed = updateScheme()
      if !performEffects() && !changed { break }
    } while passes < 12
    emitDeviceRequest()
    emitSpeechRequest?()
    emitRequests?()
    emitFeedback()
    UIAccessibility.emitAnnouncement()
    emitReviewRequest()
    if let observer=keyboardFocusDidChange {
      PocketElement(.resign,"watch"){event in
        if event.phase==21 {observer(Int(event.x),Int(event.y))}
      }.emit(0,0xf000_0000_0000_0005)
    }
    if resign {
      PocketElement(.resign, String(keyboardGeneration)).emit(0,0xf000_0000_0000_0002)
      keyboardGeneration &+= 1
      resign = false
    }else if let range=pendingTextSelection{
      PocketElement(.resign,"select \(range.lowerBound) \(range.upperBound) \(keyboardGeneration)").emit(0,0xf000_0000_0000_0002)
      keyboardGeneration &+= 1
    }
    pendingTextSelection=nil
    flushModelChanges?()
    saveDefaults()
  }
  render()
}
private var keyboardGeneration = 0

@_cdecl("scene_ptr") public func scenePtr() -> UInt32 {
  words.withUnsafeBufferPointer { UInt32(UInt(bitPattern: $0.baseAddress)) }
}
@_cdecl("scene_len") public func sceneLen() -> UInt32 { UInt32(words.count) }
@_cdecl("input_ptr") public func inputPtr(_ length: Int32) -> UInt32 {
  input = Array(repeating: 0, count: Int(length))
  return input.withUnsafeMutableBufferPointer { UInt32(UInt(bitPattern: $0.baseAddress)) }
}
// Apply a ResizeObserver batch without re-evaluating the entire tree per node.
@_cdecl("measure") public func measure(_ slot: Int32, _ width: Double, _ height: Double) {
  guard slot > 0 && slot <= actions.count else { return }
  actions[Int(slot) - 1](Event(phase: 6, x: width, y: height, startX: 0, startY: 0))
}
// Canvas text measurement determines the plot insets. Return both axes
// in one call and share the GeometryReader batch's single render.
@_cdecl("measure_plot") public func measurePlot(
  _ slot:Int32,_ left:Double,_ top:Double,_ width:Double,_ height:Double,
  _ first:Double,_ last:Double,_ bottom:Double,_ upper:Double
){
  guard slot>0 && slot<=actions.count else{return}
  let apply=actions[Int(slot)-1]
  apply(Event(phase:6,x:left,y:top,startX:width,startY:height))
  apply(Event(phase:25,x:first,y:last,startX:bottom,startY:upper))
}
@_cdecl("dispatch_event") public func dispatchEvent(
  _ slot: Int32, _ phase: Int32, _ x: Double, _ y: Double, _ sx: Double, _ sy: Double,
  _ vx:Double,_ vy:Double
) {
  transaction = nil
  if phase == 14 {
    wakeup()
  } else if phase == 13 {
    setScheme(dark: x > 0)
    environmentValues.dynamicTypeSize = DynamicTypeSize.preview(Int(y))
  } else if phase == 12 {
    cameraAvailable = x > 0
  } else if phase == 8 {
    viewport = CGSize(width: x, height: y)
  } else if phase == 7 {
    timestamp = x
  } else if slot > 0 && slot <= actions.count {
    flushAppearances()
    if phase == 1 { inputText = String(decoding: input, as: UTF8.self) }
    changingFirstResponder=phase==15
    defer{changingFirstResponder=false}
    let velocity=CGSize(width:vx.isFinite ? vx:0,height:vy.isFinite ? vy:0)
    actions[Int(slot) - 1](Event(phase: phase, x: x, y: y, startX: sx, startY: sy,velocity:velocity))
  }
  beforeWorkerIdle?()
  render()
}

// Geometry and immediate-mode drawing. Coordinates are logical points, independent of zoom.
typealias CGFloat = Double
struct CGPoint: Equatable {
  var x: Double
  var y: Double
  init(x:Double=0,y:Double=0){self.x=x;self.y=y}
  static let zero = CGPoint(x: 0, y: 0)
}
struct CGRect: Equatable {
  var origin: CGPoint
  var size: CGSize
  init(origin: CGPoint, size: CGSize) {
    self.origin = origin
    self.size = size
  }
  init(x: Double, y: Double, width: Double, height: Double) {
    self.init(origin: CGPoint(x: x, y: y), size: CGSize(width: width, height: height))
  }
  @_disfavoredOverload init<W:BinaryInteger,H:BinaryInteger>(x:Double,y:Double,width:W,height:H){
    self.init(x:x,y:y,width:Double(width),height:Double(height))
  }
  // CGRect preserves a signed size, but its accessors describe the
  // standardized bounds, including during provisional layout passes.
  var minX: Double { origin.x + min(0,size.width) }
  var minY: Double { origin.y + min(0,size.height) }
  var midX: Double { origin.x + size.width / 2 }
  var midY: Double { origin.y + size.height / 2 }
  var maxX: Double { origin.x + max(0,size.width) }
  var maxY: Double { origin.y + max(0,size.height) }
  var standardized: CGRect { CGRect(x:minX,y:minY,width:width,height:height) }
  var integral:CGRect{
    guard !isNull else{return .null}
    let x=minX.rounded(.down),y=minY.rounded(.down)
    return CGRect(x:x,y:y,width:maxX.rounded(.up)-x,height:maxY.rounded(.up)-y)
  }
  func intersection(_ other:CGRect)->CGRect{
    guard !isNull,!other.isNull else{return .null}
    let x=max(minX,other.minX),y=max(minY,other.minY)
    let right=min(maxX,other.maxX),bottom=min(maxY,other.maxY)
    guard right>=x,bottom>=y else{return .null}
    return CGRect(x:x,y:y,width:right-x,height:bottom-y)
  }
  var isEmpty: Bool { size.width == 0 || size.height == 0 }
  var isNull:Bool{origin.x == .infinity && origin.y == .infinity}
  var isInfinite:Bool{!isNull && (!width.isFinite || !height.isFinite)}
  static let null=Self(x:.infinity,y:.infinity,width:0,height:0)
  func union(_ other:CGRect)->CGRect{
    if isNull{return other}
    if other.isNull{return self}
    let x=min(minX,other.minX),y=min(minY,other.minY)
    return CGRect(x:x,y:y,width:max(maxX,other.maxX)-x,height:max(maxY,other.maxY)-y)
  }
  func intersects(_ rect:CGRect)->Bool{
    !isEmpty && !rect.isEmpty && minX<rect.maxX && maxX>rect.minX && minY<rect.maxY && maxY>rect.minY
  }
  func contains(_ point:CGPoint)->Bool{
    point.x>=minX && point.x<maxX && point.y>=minY && point.y<maxY
  }
  func contains(_ rect:CGRect)->Bool{
    rect.minX>=minX && rect.maxX<=maxX && rect.minY>=minY && rect.maxY<=maxY
  }
  var width: Double { abs(size.width) }
  var height: Double { abs(size.height) }
}
struct Angle: Hashable, AdditiveArithmetic {
  let radians: Double
  init(radians: Double) { self.radians = radians }
  init(degrees: Double) { self.init(radians: degrees * .pi / 180) }
  static func * (lhs: Self, rhs: Double) -> Self { Self(radians: lhs.radians * rhs) }
  static func * (lhs: Double, rhs: Self) -> Self { rhs * lhs }
  static func / (lhs: Self, rhs: Double) -> Self { Self(radians: lhs.radians / rhs) }
  var degrees: Double { radians * 180 / .pi }
  static let zero = Self(radians: 0)
  static func + (lhs: Self, rhs: Self) -> Self { .radians(lhs.radians + rhs.radians) }
  static func - (lhs: Self, rhs: Self) -> Self { .radians(lhs.radians - rhs.radians) }
  static prefix func - (angle: Self) -> Self { .radians(-angle.radians) }
  static func degrees(_ n: Double) -> Self { Self(radians: n * .pi / 180) }
  static func radians(_ n: Double) -> Self { Self(radians: n) }
}
// Vector paths use float32 words, with a fixed 32-byte header per paint.
// Common single ellipses and rects do not allocate a path stream.
func bits(_ d: Double) -> UInt32 { Float(d).bitPattern }
struct Path: Primitive {
  var roundedClip:String?
  private(set) var primitive: UInt32 = 0
  private(set) var bounds = CGRect(origin: .zero, size: .zero)
  private(set) var commands: [UInt32] = []
  init() {}
  init(_ draw: (inout Path) -> Void) { draw(&self) }
  init(_ rect: CGRect) {
    primitive = 1
    bounds = rect
  }
  init(ellipseIn rect: CGRect) {
    primitive = 2
    bounds = rect
  }
  private mutating func appendBounds(_ code: UInt32, _ r: CGRect) {
    commands.append(code)
    commands.append(bits(r.minX))
    commands.append(bits(r.minY))
    commands.append(bits(r.width))
    commands.append(bits(r.height))
  }
  private mutating func begin(_ code: UInt32) {
    if primitive != 0 {
      appendBounds(primitive, bounds)
      primitive = 0
    }
    commands.append(code)
  }
  private mutating func point(_ p: CGPoint) {
    commands.append(bits(p.x))
    commands.append(bits(p.y))
  }
  mutating func move(to p: CGPoint) {
    begin(3)
    point(p)
  }
  mutating func addLines(_ points: [CGPoint]) {
    guard let first = points.first else {return}
    move(to: first)
    for point in points.dropFirst(){ addLine(to:point) }
  }
  mutating func addLine(to p: CGPoint) {
    begin(4)
    point(p)
  }
  mutating func addQuadCurve(to p: CGPoint, control a: CGPoint) {
    begin(5)
    point(a)
    point(p)
  }
  mutating func addCurve(to p: CGPoint, control1 a: CGPoint, control2 b: CGPoint) {
    begin(6)
    point(a)
    point(b)
    point(p)
  }
  mutating func closeSubpath() { begin(7) }
  mutating func addRect(_ r: CGRect) {
    begin(1)
    point(r.origin)
    point(CGPoint(x: r.width, y: r.height))
  }
  mutating func addPath(_ other:Path){
    if primitive != 0 {appendBounds(primitive,bounds);primitive=0}
    roundedClip=nil
    if other.primitive != 0 {appendBounds(other.primitive,other.bounds)}
    commands.append(contentsOf:other.commands)
  }
  mutating func addRoundedRect(in rect:CGRect,cornerSize:CGSize,style:RoundedCornerStyle = .circular){
    addPath(UIBezierPath(roundedRect:rect,byRoundingCorners:.allCorners,cornerRadii:cornerSize).cgPath.path)
  }
  mutating func addEllipse(in r: CGRect) {
    begin(2)
    point(r.origin)
    point(CGPoint(x: r.width, y: r.height))
  }
  func fill(_ color: Color) -> Drawing {
    let context = GraphicsContext()
    context.fill(self, with: .color(color))
    return Drawing(context: context)
  }
  func fill(_ gradient: LinearGradient) -> PocketElement {
    PocketElement(.effect,"pathGradient "+gradient.value, fill(Color.white))
  }
  func stroke(_ color: Color, lineWidth: Double = 1) -> Drawing {
    let context = GraphicsContext()
    context.stroke(self, with: .color(color), lineWidth: lineWidth)
    return Drawing(context: context)
  }
  func stroke(_ color:Color,style:StrokeStyle)->Drawing{
    let context=GraphicsContext()
    context.stroke(self,with:.color(color),style:style)
    return Drawing(context:context)
  }
  func emit(_ parent: UInt32, _ key: UInt64) { fill(.primary).emit(parent, key) }
}
struct Drawing: Primitive {
  let context: GraphicsContext
  func emit(_ parent: UInt32, _ key: UInt64) { context.emit(parent, key, nil) }
}
struct FillStyle {
  var isEOFilled:Bool
  var isAntialiased:Bool
  init(eoFill:Bool=false,antialiased:Bool=true){isEOFilled=eoFill;isAntialiased=antialiased}
}
struct GraphicsContext {
  struct GradientOptions:OptionSet {
    let rawValue:Int
    static let linearColor=Self(rawValue:1)
  }
  enum Shading {
    case color(Color)
    case linearGradient(Gradient,startPoint:CGPoint,endPoint:CGPoint)
    case radialGradient(Gradient,center:CGPoint,startRadius:CGFloat,endRadius:CGFloat)
    case conicGradient(Gradient,center:CGPoint,angle:Angle = .zero,options:GradientOptions = [])
  }
  struct ResolvedSymbol {
    let index:UInt32
    let size:CGSize
  }
  // A copied GraphicsContext has its own opacity and the same destination.
  // Keep the flat 8-word format for opaque paths and instanced primitives.
  final class Stream {
    var words=[UInt32]()
    var symbols:CanvasSymbols?
    var matrix = CGAffineTransform.identity
    var blendMode:BlendMode = .normal
    var blurRadius:CGFloat=0
    var clipping:Clip?
  }
  final class Clip {
    let previous:Clip?
    let path:Path
    let evenOdd:Bool
    let count:Int
    init(_ path:Path,_ style:FillStyle,_ previous:Clip?){
      self.previous=previous
      self.path=path
      evenOdd=style.isEOFilled
      count=(previous?.count ?? 0)+1
    }
    func append(to stream:Stream,after current:Clip?){
      if previous !== current{previous?.append(to:stream,after:current)}
      let r=path.bounds
      stream.words.append(contentsOf:[evenOdd ? 268:12,path.primitive,bits(r.minX),bits(r.minY),
        bits(r.width),bits(r.height),0,UInt32(path.commands.count)])
      stream.words.append(contentsOf:path.commands)
    }
  }
  var clipping:Clip?
  mutating func clip(to path:Path,style:FillStyle=FillStyle()){
    guard (clipping?.count ?? 0)<128 else{return}
    clipping=Clip(path.applying(transform),style,clipping)
  }
  let stream=Stream()
  var blendMode:BlendMode = .normal
  var blurRadius:CGFloat=0
  var transform = CGAffineTransform.identity
  var opacity:Double=1
  func resolveSymbol<ID:Hashable>(id:ID)->ResolvedSymbol? {
    stream.symbols?.resolve(AnyHashable(id),into:stream)
  }
  func draw(_ symbol:ResolvedSymbol,in rect:CGRect){
    applyTransform()
    stream.words.append(contentsOf:[5,symbol.index,bits(rect.minX),bits(rect.minY),bits(rect.width),bits(rect.height),bits(opacity),0])
  }
  func draw(_ symbol:ResolvedSymbol,at point:CGPoint,anchor:UnitPoint = .center){
    let size=symbol.size
    draw(symbol,in:CGRect(x:point.x-size.width*anchor.x,y:point.y-size.height*anchor.y,width:size.width,height:size.height))
  }
  func fill(_ path: Path, with shading: Shading) { draw(path, shading, 0,.butt) }
  func stroke(_ path: Path, with shading: Shading, lineWidth: Double = 1) {
    draw(path, shading, lineWidth,.butt)
  }
  func stroke(_ path:Path,with shading:Shading,style:StrokeStyle){
    guard style.lineWidth>0 else{return}
    if !style.dash.isEmpty || style.lineJoin != .miter || style.miterLimit != 10 {
      let join:UInt32=style.lineJoin == .round ? 1:style.lineJoin == .bevel ? 2:0
      stream.words.append(contentsOf:[8,join,bits(style.miterLimit),bits(style.dashPhase),0,0,0,UInt32(style.dash.count)])
      for distance in style.dash {stream.words.append(bits(distance))}
    }
    draw(path,shading,style.lineWidth,style.lineCap)
  }
  private func color(_ c:Color)->UInt32{
    let value=c.rgba
    if opacity==1{return value}
    return value & 0xffffff00 | UInt32((Double(value&255)*min(1,max(0,opacity))).rounded())
  }
  private func gradient(_ gradient:Gradient,_ type:UInt32,_ x:Double,_ y:Double,_ z:Double,_ w:Double){
    stream.words.append(contentsOf:[3,type,bits(x),bits(y),bits(z),bits(w),0,UInt32(gradient.stops.count*2)])
    for stop in gradient.stops {
      stream.words.append(bits(stop.location))
      stream.words.append(color(stop.color))
    }
  }
  private func draw(_ path: Path, _ shading: Shading, _ line: Double,_ cap:CGLineCap) {
    applyTransform()
    var ink:UInt32=0
    switch shading {
    case .color(let c):ink=color(c)
    case .linearGradient(let g,let start,let end):gradient(g,0,start.x,start.y,end.x,end.y)
    case .radialGradient(let g,let center,let start,let end):gradient(g,1,center.x,center.y,start,end)
    case .conicGradient(let g,let center,let angle,let options):
      gradient(g,options.contains(.linearColor) ? 3:2,center.x,center.y,angle.radians,0)
    }
    let rect = path.bounds
    let flags:UInt32=cap == .round ? 256:cap == .square ? 512:0
    stream.words.append(path.primitive|flags)
    stream.words.append(ink)
    stream.words.append(bits(rect.minX))
    stream.words.append(bits(rect.minY))
    stream.words.append(bits(rect.width))
    stream.words.append(bits(rect.height))
    stream.words.append(bits(line))
    stream.words.append(UInt32(path.commands.count))
    stream.words.append(contentsOf: path.commands)
  }
  fileprivate func emit(_ parent: UInt32, _ key: UInt64, _ resize: ((Event) -> Void)?) {
    PocketElement(.canvas, "", nil, resize).emitRecord(parent, key, stream.words)
  }
}
struct Canvas: Primitive {
  let renderer: (inout GraphicsContext, CGSize) -> Void
  var symbols:Group?
  init(opaque:Bool=false,colorMode:ColorRenderingMode = .nonLinear,rendersAsynchronously:Bool=false,
       renderer: @escaping (inout GraphicsContext, CGSize) -> Void) { self.renderer = renderer }
  init(opaque:Bool=false,colorMode:ColorRenderingMode = .nonLinear,rendersAsynchronously:Bool=false,
       renderer:@escaping (inout GraphicsContext,CGSize)->Void,@ViewBuilder symbols:()->Group) {
    self.renderer=renderer
    self.symbols=symbols()
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let size = measurements[key] ?? viewport
    measured[key] = size
    var context = GraphicsContext()
    if let symbols {
      let source=CanvasSymbols()
      source.collect(symbols,key:SwiftUI.path(key,97))
      context.stream.symbols=source
    }
    renderer(&context, size)
    context.emit(parent, key) { e in measurements[key] = CGSize(width: e.x, height: e.y) }
  }
}
enum ColorRenderingMode {case nonLinear,linear,extendedLinear}
enum CGLineJoin:String {case miter,round,bevel}
struct StrokeStyle {
  var lineWidth:Double=1
  var lineCap:CGLineCap = .butt
  var lineJoin:CGLineJoin = .miter
  var miterLimit:Double=10
  var dash:[Double]=[]
  var dashPhase:Double=0
}
// Deliver raw path commands to Rust. Retaining the packed representation
// lets scene diffing skip identical contours on every animation frame.
struct MeasuredClip:Primitive {
  let content:any View
  let outline:(CGRect)->Path
  let evenOdd:Bool
  func emit(_ parent:UInt32,_ key:UInt64){
    let size=measurements[key] ?? viewport
    measured[key]=size
    let p=outline(CGRect(origin:.zero,size:size))
    var record:[UInt32]=[0xff435053,evenOdd ? 1:0]
    if p.primitive != 0{
      let r=p.bounds
      record += [p.primitive,bits(r.minX),bits(r.minY),bits(r.width),bits(r.height)]
    }else if p.commands.count<=32766{
      record+=p.commands
    }
    PocketElement(.clipShape,"",content){event in
      measurements[key]=CGSize(width:event.x,height:event.y)
    }.emitRecord(parent,key,record)
  }
}
struct PaintedOutline:Primitive{
  let outline:(CGRect)->Path
  let color:Color
  let width:Double
  func emit(_ parent:UInt32,_ key:UInt64){
    GeometryReader { proxy in
      let path=outline(CGRect(origin:.zero,size:proxy.size))
      if width>0 {path.stroke(color,lineWidth:width)}
      else{path.fill(color)}
    }.emit(parent,key)
  }
}
protocol Shape: Primitive {
  var shape: String { get }
  func path(in rect:CGRect)->Path
}
extension Shape {
  func path(in rect:CGRect)->Path{Path(rect)}
  var shape:String{path(in:CGRect(x:0,y:0,width:2048,height:2048)).roundedClip ?? "path"}
  private func customShape(_ color:Color,_ width:Double)->PocketElement{
    PocketElement(.effect,"shapePath",PaintedOutline(outline:self.path(in:),color:color,width:width))
  }
  func strokeBorder(_ color:Color,lineWidth:Double=1)->PocketElement{strokeBorder(color,style:StrokeStyle(lineWidth:lineWidth))}
  func strokeBorder(_ gradient: LinearGradient, lineWidth: Double = 1) -> PocketElement {
    strokeBorder(gradient, style: StrokeStyle(lineWidth: lineWidth))
  }
  func strokeBorder(_ gradient: LinearGradient, style: StrokeStyle) -> PocketElement {
    guard style.lineWidth > 0 else { return fill(.clear) }
    return PocketElement(.effect, "pathGradient " + gradient.value, strokeBorder(.white, style: style))
  }
  func strokeBorder(lineWidth:Double=1)->PocketElement{strokeBorder(style:StrokeStyle(lineWidth:lineWidth))}
  func strokeBorder(_ color:Color?=nil,style:StrokeStyle)->PocketElement {
    if style.lineWidth<=0 {return fill(.clear)}
    let dash=style.dash.map{String($0)}.joined(separator:",")
    return PocketElement(.shape,"\(shape) \(color?.rawValue ?? "currentColor") \(style.lineWidth) \(style.dashPhase) \(dash)")
  }
  func fill(_ color: Color) -> PocketElement {
    let value=shape
    return value=="path" ? customShape(color,0) : insetPaint(PocketElement(.shape,"\(value) \(color.rawValue) 0"))
  }
  func stroke(lineWidth:Double=1)->PocketElement{
    if lineWidth<=0{return fill(.clear)}
    if shape=="path"{return customShape(.primary,lineWidth)}
    return PocketElement(.shape,"\(shape) currentColor \(lineWidth)")
  }
  func stroke(_ color: Color, lineWidth: Double = 1) -> PocketElement {
    if lineWidth<=0{return fill(.clear)}
    let value=shape
    return value=="path" ? customShape(color,lineWidth) : insetPaint(PocketElement(.shape, "\(value) \(color.rawValue) \(lineWidth)"))
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let value=shape
    if value=="path" {customShape(.primary,0).emit(parent,key)}
    else {insetPaint(PocketElement(.shape, "\(value) currentColor 0")).emit(parent, key)}
  }
}
struct Circle: Shape {
  let shape = "circle"
  func path(in r:CGRect)->Path{
    let size=min(r.width,r.height)
    return Path(ellipseIn:CGRect(x:r.midX-size/2,y:r.midY-size/2,width:size,height:size))
  }
}
struct Ellipse: Shape {
  let shape = "ellipse"
  func path(in r:CGRect)->Path{Path(ellipseIn:r)}
}
struct Rectangle: Shape { let shape = "rect" }
enum RoundedCornerStyle { case circular, continuous }
struct Capsule: Shape {
  let shape = "capsule"
  init(style: RoundedCornerStyle = .continuous) {}
  func path(in r:CGRect)->Path{Path(UIBezierPath(roundedRect:r,cornerRadius:min(r.width,r.height)/2).cgPath)}
}
struct RoundedRectangle: Shape {
  let cornerRadius: Double
  init(cornerSize:CGSize,style:RoundedCornerStyle = .continuous){
    self.init(cornerRadius:min(cornerSize.width,cornerSize.height),style:style)
  }
  init(cornerRadius: Double, style: RoundedCornerStyle = .continuous) {
    self.cornerRadius = cornerRadius
  }
  var shape: String { String(cornerRadius) }
  func path(in r:CGRect)->Path{Path(UIBezierPath(roundedRect:r,cornerRadius:cornerRadius).cgPath)}
}
struct Image: Primitive {
  enum Interpolation: String { case none, low, medium, high }
  private var interpolationMode: Interpolation?
  private var symbolMode:SymbolRenderingMode?
  func symbolRenderingMode(_ mode:SymbolRenderingMode?)->Self{
    var copy=self
    copy.symbolMode=mode
    return copy
  }
  func antialiased(_ enabled: Bool) -> Self {
    enabled ? self : interpolation(.none)
  }
  func interpolation(_ mode: Interpolation) -> Self {
    var copy = self
    copy.interpolationMode = mode
    return copy
  }
  enum Scale { case small, medium, large }
  private var configuredScale:Scale?
  enum TemplateRenderingMode { case original, template }
  var systemName: String
  var token: Int?
  var named: String?
  var rendered: CGImage?
  var renderedLabel = ""
  var fit = "contain"
  var flexible = false
  var template = false
  init(_ name: String) {
    systemName = ""
    named = name
  }
  init(_ name:String,label:Text){
    self.init(name)
    renderedLabel=label.value
  }
  init(systemName: String) { self.systemName = systemName }
  init(systemName:String,variableValue:Double?){self.init(systemName:systemName)}
  init(uiImage: UIImage) {
    systemName = uiImage.symbol ?? ""
    named = uiImage.assetName
    if let config=uiImage.configuration as? UIImage.SymbolConfiguration{
      switch config.scale{
      case .small:configuredScale = .small
      case .large:configuredScale = .large
      case .medium:configuredScale = .medium
      default:break
      }
    }
    // Raw photos keep their single cached image node and natural dimensions.
    // Only recorded, non-bitmap views need the snapshot renderer.
    rendered = uiImage.token==0 ? uiImage.cgImage:nil
    if rendered == nil && named == nil && uiImage.symbol == nil {token = uiImage.token}
  }
  enum ResizingMode {case stretch,tile}
  func resizable(resizingMode:ResizingMode = .stretch) -> Self {
    var copy = self
    copy.flexible = true
    if resizingMode == .tile{copy.fit="tile"}
    return copy
  }
  func renderingMode(_ mode:TemplateRenderingMode?) -> Self {
    var copy = self
    copy.template = mode == .template
    return copy
  }
  func scaledToFit() -> Self {
    var copy = self
    copy.fit = "contain"
    return copy
  }
  func scaledToFill() -> Self {
    var copy = self
    copy.fit = "cover"
    return copy
  }
  func aspectRatio(contentMode: ContentMode) -> Self {
    contentMode == .fit ? scaledToFit() : scaledToFill()
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let scale=configuredScale{
      var image=self
      image.configuredScale=nil
      image.imageScale(scale).emit(parent,key)
      return
    }
    if let mode=symbolMode {
      var image=self
      image.symbolMode=nil
      PocketElement(.effect,"symbolRendering "+mode.rawValue,image).emit(parent,key)
      return
    }
    if let mode = interpolationMode {
      var image = self
      image.interpolationMode = nil
      PocketElement(.effect, "interpolation \(mode.rawValue)", image).emit(parent, key)
    } else if let rendered {
      emitImage(rendered,parent:parent,key:key)
    } else if let token {
      PocketElement(.photo, "\(token) \(fit)").emit(parent, key)
    } else if let named {
      let asset=PocketElement(.asset, (flexible ? fit : "auto") + (template ? " template" : "") + "\0" + named)
      (renderedLabel.isEmpty ? asset:asset.accessibilityLabel(renderedLabel)).emit(parent,key)
    } else {
      let variant = environmentValues.symbolVariants.suffix
      let name = systemName.hasSuffix(variant) ? systemName : systemName + variant
      PocketElement(.image, (flexible ? fit : "auto") + "\0" + name).emit(parent, key)
    }
  }
}
extension View {
  func offset(x: Double = 0, y: Double = 0) -> PocketElement { PocketElement(.offset, "\(x) \(y)", self) }
  func offset(_ size: CGSize) -> PocketElement { offset(x: size.width, y: size.height) }
  func position(x: Double, y: Double) -> PocketElement { PocketElement(.offset, "\(x) \(y) absolute", self) }
  func position(_ p: CGPoint) -> PocketElement { position(x: p.x, y: p.y) }
  func rotationEffect(_ angle: Angle) -> PocketElement { PocketElement(.rotation, String(angle.radians), self) }
  func scaleEffect(_ amount: Double) -> PocketElement { PocketElement(.scale, String(amount), self) }
  func clipped() -> PocketElement { PocketElement(.clipped, "", self) }
  func allowsHitTesting(_ flag: Bool) -> PocketElement { PocketElement(.hit, String(flag), self) }
  func accessibilityHidden(_ flag: Bool) -> PocketElement { PocketElement(.accessibility, String(flag), self) }
  func accessibilityLabel(_ text: String) -> PocketElement {
    PocketElement(.accessibility, "label " + text, self)
  }
  @_disfavoredOverload func accessibilityLabel(_ text:LocalizedStringKey)->PocketElement{
    accessibilityLabel(text.resolved)
  }
  func accessibilityLabel(_ text: PocketElement) -> PocketElement {
    accessibilityLabel(text.value)
  }
  func contentShape<S: Shape>(_ shape: S) -> PocketElement { PocketElement(.contentShape, shape.shape, self) }
  func ignoresSafeArea() -> PocketElement { PocketElement(.safeArea, "", self) }
  func lineLimit(_ n: Int?) -> PocketElement { PocketElement(.lineLimit, n.map(String.init) ?? "none", self) }
  func hidden() -> PocketElement { PocketElement(.hidden, "", self) }
  func onTapGesture(perform: @escaping () -> Void) -> PocketElement {
    PocketElement(.tap, "", self) { _ in perform() }
  }
  func shadow(color: Color = .gray, radius: Double, x: Double = 0, y: Double = 0) -> PocketElement {
    PocketElement(.shadow, "\(color.rawValue) \(radius) \(x) \(y)", self)
  }
}
typealias PeriodicTimelineSchedule=AnimationTimelineSchedule
extension AnimationTimelineSchedule{
  init(from:Date,by interval:Double){self = .periodic(from:from,by:interval)}
}
struct AnimationTimelineSchedule {
  let interval: Double
  var start:Date?
  static func periodic(from date:Date,by interval:Double)->Self {
    Self(interval:max(0.001,interval),start:date)
  }
  static var animation: Self { Self(interval: 0) }
  static func animation(minimumInterval: Double? = nil, paused: Bool = false) -> Self {
    Self(interval: paused ? -1 : (minimumInterval ?? 0))
  }
}
struct TimelineView: Primitive {
  struct Context { let date: Date }
  private final class Timing {
    let start:Date
    var last:Date
    init(_ value:Date){start=value;last=value}
  }
  let schedule: AnimationTimelineSchedule
  let content: (Context) -> Group
  init(_ schedule: AnimationTimelineSchedule, @ViewBuilder content: @escaping (Context) -> Group) {
    self.schedule = schedule
    self.content = content
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let now = timestamp == 0 ? Date.now : Date(timeIntervalSinceReferenceDate: timestamp)
    let date:Date
    if let start=schedule.start {
      // A nested animation may tick at 60 Hz. The coarser light, weather,
      // clock or other periodic sample must keep its original date.
      let state=retainObject(key){Timing(start)}
      let elapsed=max(0,now.timeIntervalSince(state.start))
      date=state.start.addingTimeInterval((elapsed/schedule.interval).rounded(.down)*schedule.interval)
    }else{
      let state=retainObject(key){Timing(now)}
      if schedule.interval>=0 {state.last=now}
      date=state.last
    }
    PocketElement(
      .timeline, String(schedule.interval),
      content(Context(date:date))
    ).emit(parent, key)
  }
}
// Keep scoped math imports here. A second non-exported scoped import in a
// different file can mask the re-export in a whole-module Swift build.
@_exported import func WASILibc.sin
@_exported import func WASILibc.cos
@_exported import func WASILibc.log
@_exported import func WASILibc.log10
@_exported import func WASILibc.pow
@_exported import func WASILibc.sqrt
@_exported import func WASILibc.floor
@_exported import func WASILibc.ceil
@_exported import func WASILibc.fmod
@_exported import func WASILibc.atan2

func List(@ViewBuilder content: () -> Group) -> PocketElement { PocketElement(.list, "", content()) }
func List(_ data:Range<Int>,@ViewBuilder rowContent:(Int)->Group)->PocketElement{
  List(data,id:\.self,rowContent:rowContent)
}
func List<R: RandomAccessCollection, ID: Hashable>(
  _ data: R, id: KeyPath<R.Element, ID>,
  @ViewBuilder rowContent: (R.Element) -> Group
) -> PocketElement {
  List { ForEach(data, id: id, content: rowContent) }
}
struct Form:Primitive {
  private let list:PocketElement
  init(@ViewBuilder content: () -> Group) {
    list=PocketElement(.list, "form", content().environment(\.insideForm,true))
  }
  func emit(_ parent:UInt32,_ key:UInt64){list.emit(parent,key)}
}
struct EmptyView: Primitive {
  func emit(_ parent: UInt32, _ key: UInt64) {}
}

func retainObject<T: AnyObject>(_ key: UInt64, _ make: () -> T) -> T {
  let value = (previous[key] as? T) ?? make()
  mounted[key] = value
  return value
}

@_cdecl("restore_default") public func restorePreference(_ keyLength: Int32) {
  let count = Int(keyLength)
  guard count >= 0 && count <= input.count else { return }
  restoreDefault(
    String(decoding: input.prefix(count), as: UTF8.self),
    String(decoding: input.dropFirst(count), as: UTF8.self))
}
