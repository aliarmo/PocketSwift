import FoundationEssentials
import WASILibc

// Intrinsic controls and containers shared with SwiftUI source.
enum VerticalAlignment: String { case top, center, bottom, firstTextBaseline, lastTextBaseline }
enum Edge: String {
  case top, bottom, leading, trailing
  struct Set: OptionSet {
    let rawValue: Int
    static let top = Self(rawValue: 1)
    static let leading = Self(rawValue: 2)
    static let bottom = Self(rawValue: 4)
    static let trailing = Self(rawValue: 8)
    static let horizontal: Self = [.leading, .trailing]
    static let vertical: Self = [.top, .bottom]
    static let all: Self = [.horizontal, .vertical]
  }
}
enum Axis {
  case horizontal,vertical
  struct Set: OptionSet {
    let rawValue: Int
    static let vertical = Self(rawValue: 1)
    static let horizontal = Self(rawValue: 2)
  }
}
extension View {
  func frame(maxWidth:CGFloat,minHeight:CGFloat,alignment:Alignment = .center) -> PocketElement {
    PocketElement(.minimum,String(minHeight),self).frame(maxWidth:maxWidth,alignment:alignment)
  }
  func frame(maxWidth:CGFloat = .infinity,maxHeight:CGFloat,alignment:Alignment) -> PocketElement {
    PocketElement(.flexible,"\(maxWidth.isInfinite ? -1:maxWidth) \(maxHeight.isInfinite ? -1:maxHeight) \(alignment.rawValue)",self)
  }
  func padding(_ insets:EdgeInsets) -> PocketElement {
    PocketElement(.padding, "\(insets.top) \(insets.trailing) \(insets.bottom) \(insets.leading)",self)
  }
  func padding(_ edges: Edge.Set, _ length: CGFloat = 16) -> PocketElement {
    let values: [Edge.Set] = [.top, .trailing, .bottom, .leading]
    return PocketElement(
      .padding, values.map { edges.contains($0) ? String(length) : "0" }.joined(separator: " "),
      self)
  }
  @_disfavoredOverload func tint(_ value:Color?) -> some View {
    if let value { return Group([self.tint(value)]) }
    return Group([self])
  }
  func tint(_ value: Color) -> PocketElement { PocketElement(.tint, value.rawValue, self) }
  func frame(maxWidth: CGFloat, alignment: Alignment) -> PocketElement {
    PocketElement(.wide, "\(maxWidth.isInfinite ? -1:maxWidth) \(alignment.rawValue)", self)
  }
  func frame(width: CGFloat? = nil, height: CGFloat? = nil, alignment: Alignment) -> PocketElement {
    let mask = (width == nil ? 0 : 1) + (height == nil ? 0 : 2)
    return PocketElement(.frame, "\(mask) \(width ?? -1) \(height ?? -1) \(alignment.rawValue)", self)
  }
  func frame(minHeight: CGFloat) -> PocketElement { PocketElement(.minimum, String(minHeight), self) }
  func multilineTextAlignment(_ alignment: TextAlignment) -> PocketElement {
    PocketElement(.textAlign, alignment.rawValue, self)
  }
}
enum TextAlignment: String { case leading, center, trailing }
func Label(_ title: String, systemImage: String) -> PocketElement {
  Label { Text(title) } icon: { Image(systemName: systemImage) }
}
@_disfavoredOverload
func ForEach<R: RandomAccessCollection,Content:View>(_ data:R,content:(R.Element)->Content)
  ->Group where R.Element:Identifiable {
  ForEach(data,id:\.id){element in Group([content(element)])}
}
func ForEach<R: RandomAccessCollection>(_ data: R, @ViewBuilder content: (R.Element) -> Group)
  -> Group where R.Element: Identifiable
{
  ForEach(data, id: \.id, content: content)
}
func List<R: RandomAccessCollection>(_ data: R, @ViewBuilder rowContent: (R.Element) -> Group)
  -> PocketElement where R.Element: Identifiable
{
  List(data, id: \.id, rowContent: rowContent)
}
func LazyVStack(
  alignment: HorizontalAlignment = .center, spacing: CGFloat = 8, @ViewBuilder content: () -> Group
) -> PocketElement {
  VStack(alignment: alignment, spacing: spacing, content: content)
}
func LazyHStack(
  alignment: VerticalAlignment = .center, spacing: CGFloat = 8, @ViewBuilder content: () -> Group
) -> PocketElement {
  HStack(alignment: alignment, spacing: spacing, content: content)
}
struct GridItem {
  enum Size {
    case fixed(CGFloat)
    case flexible(minimum: CGFloat = 10, maximum: CGFloat = .infinity)
    case adaptive(minimum: CGFloat, maximum: CGFloat = .infinity)
  }
  let size: Size
  let spacing: CGFloat?
  let alignment: Alignment?
  init(_ size: Size = .flexible(), spacing: CGFloat? = nil, alignment: Alignment? = nil) {
    self.size = size
    self.spacing = spacing
    self.alignment = alignment
  }
  var token: String {
    switch size {
    case .fixed(let value): return "\(max(0,value))px"
    case .flexible(let min, let max):
      return "minmax(\(min)px,\(max.isInfinite ? "1fr":String(max)+"px"))"
    case .adaptive(let min, let max):
      // Even one adaptive track must fit a proposal narrower than its ideal minimum.
      return "repeat(auto-fill,minmax(min(100%,\(min)px),\(max.isInfinite ? "1fr":String(max)+"px")))"
    }
  }
}
func LazyVGrid(
  columns: [GridItem], alignment: HorizontalAlignment = .center, spacing: CGFloat = 8,
  @ViewBuilder content: () -> Group
) -> PocketElement {
  PocketElement(
    .grid,
    "\(spacing) \(columns.first?.spacing ?? 8)\0" + columns.map { $0.token }.joined(separator: " ") +
      "\0" + (columns.first?.alignment?.vertical.rawValue ?? ""),
    content())
}
func LazyHGrid(rows:[GridItem],alignment:VerticalAlignment = .center,spacing:CGFloat=8,
               @ViewBuilder content:()->Group)->PocketElement{
  PocketElement(.grid,"\(rows.first?.spacing ?? 8) \(spacing)\0"+rows.map{$0.token}.joined(separator:" ") +
    "\0"+alignment.rawValue+"\0horizontal",content())
}
struct UnitPoint {
  let x, y: CGFloat
  static let zero=Self(x:0,y:0)
  static let topLeading = Self(x: 0, y: 0), topTrailing = Self(x: 1, y: 0), top = Self(x: 0.5, y: 0)
  static let leading = Self(x: 0, y: 0.5), trailing = Self(x: 1, y: 0.5),
    center = Self(x: 0.5, y: 0.5)
  static let bottomLeading = Self(x: 0, y: 1), bottomTrailing = Self(x: 1, y: 1),
    bottom = Self(x: 0.5, y: 1)
}
struct LinearGradient: Primitive {
  let gradient:Gradient
  var colors:[Color]{gradient.colors}
  let startPoint, endPoint: UnitPoint
  init(gradient:Gradient,startPoint:UnitPoint,endPoint:UnitPoint){
    self.gradient=gradient
    self.startPoint=startPoint
    self.endPoint=endPoint
  }
  init(colors:[Color],startPoint:UnitPoint,endPoint:UnitPoint){
    self.init(gradient:Gradient(colors:colors),startPoint:startPoint,endPoint:endPoint)
  }
  init(stops:[Gradient.Stop],startPoint:UnitPoint,endPoint:UnitPoint){
    self.init(gradient:Gradient(stops:stops),startPoint:startPoint,endPoint:endPoint)
  }
  var value: String {
    let angle = WASILibc.atan2(endPoint.x - startPoint.x, startPoint.y - endPoint.y)
    return "\(angle) " + gradient.fields
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    PocketElement(.gradient, value, Color.clear).emit(parent, key)
  }
}
extension View {
  func background(_ fill: LinearGradient) -> PocketElement { PocketElement(.gradient, fill.value, self) }
}
extension LinearGradient {
  static func linearGradient(colors:[Color], startPoint:UnitPoint, endPoint:UnitPoint) -> Self {
    Self(colors:colors,startPoint:startPoint,endPoint:endPoint)
  }
  static func linearGradient(stops:[Gradient.Stop],startPoint:UnitPoint,endPoint:UnitPoint)->Self{
    Self(gradient:Gradient(stops:stops),startPoint:startPoint,endPoint:endPoint)
  }
  static func linearGradient(gradient:Gradient, startPoint:UnitPoint, endPoint:UnitPoint) -> Self {
    Self(gradient:gradient,startPoint:startPoint,endPoint:endPoint)
  }
}
// Chained implicit members in .background(.indigo.gradient) and
// .foregroundStyle(.indigo.shadow(...)) begin in the result type.
protocol StyleColors {}
extension LinearGradient: StyleColors {}
extension AnyShapeStyle: StyleColors {}
extension StyleColors {
  static var red: Color { .red }
  static var orange: Color { .orange }
  static var yellow: Color { .yellow }
  static var green: Color { .green }
  static var blue: Color { .blue }
  static var black: Color { .black }
  static var white: Color { .white }
  static var purple: Color { .purple }
  static var pink: Color { .pink }
  static var mint: Color { .mint }
  static var cyan: Color { .cyan }
  static var gray: Color { .gray }
  static var accentColor: Color { .accentColor }
  static var primary: Color { .primary }
  static var secondary: Color { .secondary }
  static var indigo: Color { .indigo }
  static var teal: Color { .teal }
}

enum TabRole:String{case search,prominent}
enum TabCustomizationBehavior{case automatic,disabled}
enum TabCustomizationPlacement:Hashable{case sidebar,tabBar}
enum TabSectionExpansion{case expanded,collapsed,automatic}
struct TabViewCustomization:Equatable,Codable {
  var order=[String]()
}
struct TabSection:Primitive {
  let title:String
  let items:Group
  var expansion=TabSectionExpansion.automatic
  var fixed=Set<TabCustomizationPlacement>()
  init(_ title:String,@ViewBuilder content:()->Group){self.title=title;items=content()}
  func defaultSectionExpansion(_ expansion:TabSectionExpansion)->Self{
    var copy=self
    copy.expansion=expansion
    return copy
  }
  func customizationBehavior(_ behavior:TabCustomizationBehavior,for placements:TabCustomizationPlacement...)->Self{
    var copy=self
    if behavior == .disabled{copy.fixed.formUnion(placements)}else{copy.fixed.subtract(placements)}
    return copy
  }
  func emit(_ parent:UInt32,_ key:UInt64){items.emit(parent,key)}
}
struct TabItem: Primitive {
  let content: any View
  let label: Group
  var tagValue: AnyHashable?
  var indicator:Text?
  var needsLabel=false
  var role:TabRole?
  var customization:String?
  var section:String?
  var collapsed=false
  var fixed=false
  func customizationID(_ id:String)->Self{var copy=self;copy.customization=id;return copy}
  func help(_ text:String)->Self{
    var copy=TabItem(content:content,label:Group([label.help(text)]),tagValue:tagValue,indicator:indicator,needsLabel:needsLabel)
    copy.role=role
    copy.customization=customization
    return copy
  }
  func badge(_ text:Text?)->Self{var copy=self;copy.indicator=text;return copy}
  func badge(_ string:String?)->Self{badge(string.map{Text(verbatim:$0)})}
  func badge(_ count:Int)->Self{badge(count==0 ? nil:String(count))}
  func tag<T: Hashable>(_ tag: T) -> TabItem {
    var copy = self
    copy.tagValue = AnyHashable(tag)
    return copy
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let slot=tabLabelSlot,slot.item==nil{slot.item=self}
    content.emit(parent,key)
  }
}
extension View {
  func tabItem(@ViewBuilder _ label: () -> Group) -> TabItem {
    TabItem(content: self, label: label())
  }
}
func Tab<T: Hashable>(value: T, @ViewBuilder content: () -> Group, @ViewBuilder label: () -> Group) -> TabItem {
  TabItem(content: content(), label: label(), tagValue: AnyHashable(value))
}
func Tab<T: Hashable>(_ title: String, systemImage: String, value: T, role:TabRole?=nil,@ViewBuilder content: () -> Group) -> TabItem {
  var item=Tab(value: value, content: content) { Label(title, systemImage: systemImage) }
  item.role=role
  return item
}
func Tab(_ title: String, systemImage: String,role:TabRole?=nil, @ViewBuilder content: () -> Group) -> TabItem {
  TabItem(content: content(), label: Group([Label(title, systemImage: systemImage)]),role:role)
}
func LabeledContent(@ViewBuilder content: () -> Group, @ViewBuilder label: () -> Group) -> PocketElement {
  HStack {
    label()
    Spacer()
    content().foregroundStyle(.secondary)
  }
}
func LabeledContent(_ title: String, @ViewBuilder content: () -> Group) -> PocketElement {
  LabeledContent(content: content) { Text(title) }
}
func LabeledContent(_ title: String, value: String) -> PocketElement {
  LabeledContent(title) { Text(verbatim: value) }
}
private final class TabSelection { var index = 0 }
// A tab can declare its label inside a child view's body. Collect that
// preference while emitting the page and read it when emitting its bar.
// Evaluating the child's body twice would duplicate state and onAppear.
private final class TabLabelSlot {
  var item:TabItem?
}
private var tabLabelSlot:TabLabelSlot?
private struct TabLabel:Primitive {
  let fallback:TabItem
  let slot:TabLabelSlot?
  func emit(_ parent:UInt32,_ key:UInt64){
    let item=slot?.item ?? fallback
    if let badge=item.indicator {
      Group([item.label,PocketElement(.effect,"tabBadge",badge)]).emit(parent,key)
    }else{item.label.emit(parent,key)}
  }
}
private struct TabPage: Primitive {
  let selected: Bool
  let content: any View
  let slot:TabLabelSlot?
  func emit(_ parent: UInt32, _ key: UInt64) {
    let previous = visibleBranch
    let outer=tabLabelSlot
    tabLabelSlot=slot
    visibleBranch = previous && selected
    defer { visibleBranch = previous;tabLabelSlot=outer }
    PocketElement(.tabPage, selected ? "on" : "off", content).emit(parent, key)
  }
}
// Page selection needs all tags but only the visible page's view hierarchy.
// Keep evaluation in the Swift environment for this render, with no view
// cache to invalidate when the model, language or parent state changes.
struct DeferredPage<Content:View>:Primitive {
  let build:()->Content
  init(_ content:@autoclosure @escaping ()->Content){build=content}
  func emit(_ parent:UInt32,_ key:UInt64){build().emit(parent,key)}
}
struct PageTabViewStyle {
  enum IndexDisplayMode {case automatic,always,never}
  let mode:IndexDisplayMode
  var adaptive=false
  static var sidebarAdaptable:Self{var style=Self();style.adaptive=true;return style}
  init(indexDisplayMode:IndexDisplayMode = .automatic){mode=indexDisplayMode}
  static var page:Self{Self()}
  static func page(indexDisplayMode:IndexDisplayMode)->Self{Self(indexDisplayMode:indexDisplayMode)}
}
private enum PocketPageStyle:EnvironmentKey{static let defaultValue:PageTabViewStyle?=nil}
private extension EnvironmentValues {
  var inheritedPageStyle:PageTabViewStyle?{
    get{self[PocketPageStyle.self]}
    set{self[PocketPageStyle.self]=newValue}
  }
}
extension View {
  func tabViewStyle(_ style:PageTabViewStyle)->some View{environment(\.inheritedPageStyle,style)}
}
struct TabView: Primitive {
  private var paging:PageTabViewStyle?
  private var customization:Binding<TabViewCustomization>?
  func tabViewCustomization(_ value:Binding<TabViewCustomization>)->Self{
    var copy=self
    copy.customization=value
    return copy
  }
  func tabViewStyle(_ style:PageTabViewStyle)->Self{
    var result=self
    result.paging=style
    return result
  }
  let content: Group
  let selection: (() -> AnyHashable)?
  let update: ((AnyHashable) -> Void)?
  init(@ViewBuilder content: () -> Group) {
    self.content = content()
    selection = nil
    update = nil
  }
  init<T: Hashable>(selection: Binding<T>, @ViewBuilder content: () -> Group) {
    self.content = content()
    self.selection = { AnyHashable(selection.wrappedValue) }
    self.update = { if let value = $0.base as? T { selection.wrappedValue = value } }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let local = retainObject(key) { TabSelection() }
    var items = [TabItem]()
    var labelled = false
    let style=paging ?? environmentValues.inheritedPageStyle
    let sidebar=style?.adaptive==true && environmentValues.horizontalSizeClass == .regular
    func collect(_ group: Group) {
      for view in group.children {
        if let group = view as? Group {
          collect(group)
        } else if let section=view as? TabSection {
          let start=items.count
          collect(section.items)
          for i in start..<items.count{
            items[i].fixed=section.fixed.contains(sidebar ? .sidebar:.tabBar)
            if sidebar{
              items[i].section=section.title
              items[i].collapsed=section.expansion == .collapsed
            }
          }
        } else if let item = view as? TabItem {
          labelled = true
          items.append(item)
        } else if let tag=view as? PickerTag {
          items.append(TabItem(content:tag.content,label:Group([Text(String(items.count+1))]),tagValue:tag.value as? AnyHashable,needsLabel:true))
        } else if let rows=view as? RangeRows {
          for i in rows.data{collect(rows.content(i))}
        } else {
          items.append(TabItem(content:view,label:Group([Text(String(items.count+1))]),needsLabel:true))
        }
      }
    }
    collect(content)
    let customizable=customization != nil && style?.adaptive == true
    if customizable,let order=customization?.wrappedValue.order,!order.isEmpty{
      let slots=items.indices.filter{items[$0].customization != nil && !items[$0].fixed}
      let sorted=slots.sorted{(order.firstIndex(of:items[$0].customization!) ?? Int.max)<(order.firstIndex(of:items[$1].customization!) ?? Int.max)}
      let original=items
      for (slot,source) in zip(slots,sorted){items[slot]=original[source]}
    }
    let current = selection?()
    let index =
      current.flatMap { choice in
        items.indices.first { (items[$0].tagValue ?? AnyHashable($0)) == choice }
      } ?? min(local.index, max(0, items.count - 1))
    if let paging=style,!paging.adaptive,!items.isEmpty{
      let tags=items.indices.map{items[$0].tagValue ?? AnyHashable($0)}
      func choose(_ i:Int) {
        guard tags.indices.contains(i),i != index else{return}
        local.index=i
        withAnimation(.easeInOut(duration:0.22)){update?(tags[i])}
      }
      // Keep only the current page in the live scene. Long week or month
      // ranges should not create hundreds of hidden DOM nodes or timers.
      let page=Group([items[index].content],keys:[stableHash(tags[index])])
      let body=PocketElement(.pager,"h",page){event in choose(index+Int(event.x))}
      if paging.mode == .never || paging.mode == .automatic && items.count<=1{
        body.emit(parent,path(key,1))
      }else{
        let dots=PocketElement(.pageDots,"\(items.count) \(index) "+UIPageControl.appearance().indicatorColors()){event in choose(Int(event.x))}
        body.overlay(alignment:.bottom){dots}.emit(parent,path(key,1))
      }
      return
    }
    var pages = [any View]()
    var buttons = [any View]()
    for i in items.indices {
      let item = items[i]
      let value = item.tagValue ?? AnyHashable(i)
      let slot=item.needsLabel ? TabLabelSlot():nil
      pages.append(TabPage(selected:index==i,content:item.content,slot:slot))
      let label=TabLabel(fallback:item,slot:slot)
      buttons.append(
        PocketElement(.button, "", label) { _ in
          local.index = i
          update?(value)
        })
    }
    let keys=customizable ? items.indices.map{i in items[i].customization.map{stableHash($0)} ?? UInt64(i)}:nil
    let metadata=items.map{item in
      [item.role?.rawValue ?? "",customizable && !item.fixed && item.customization != nil ? "1":"0",
       item.collapsed ? "1":"0",item.section ?? ""].joined(separator:"\t")
    }
    let extra=sidebar || customizable || items.contains(where:{$0.role != nil})
      ? "\0"+metadata.joined(separator:"\0"):""
    let move:((Event)->Void)?=customizable ? {event in
      guard let from=Int(exactly:event.x),items.indices.contains(from),let customization else{return}
      let slots=items.indices.filter{items[$0].customization != nil && !items[$0].fixed}
      guard let slot=slots.firstIndex(of:from) else{return}
      let target=slot+(event.y>0 ? 1:-1)
      guard slots.indices.contains(target) else{return}
      var ids=slots.map{items[$0].customization!}
      ids.swapAt(slot,target)
      if selection == nil{
        if local.index==from{local.index=slots[target]}
        else if local.index==slots[target]{local.index=from}
      }
      customization.wrappedValue.order=ids
    }:nil
    let bar = PocketElement(.tabBar, String(index)+extra, Group(buttons,keys:keys,scrollIDs:false),move)
    if !labelled && UITabBar.appearance().backgroundImage != nil {
      pages.append(bar.hidden())
    } else { pages.append(bar) }
    let pageKeys=keys.map{$0+[UInt64.max]}
    PocketElement(.tabs, sidebar ? "sidebar":"", Group(pages,keys:pageKeys,scrollIDs:false)).emit(parent, key)
  }
}

private var preferences = [String: String]()
private var preferenceTypes = [String: Character]()
private var dirty = Set<String>()

private func storeDefault(_ key: String, _ text: String?, _ type: Character) {
  if preferences[key] == text && preferenceTypes[key] == type { return }
  preferences[key] = text
  preferenceTypes[key] = text == nil ? nil : type
  dirty.insert(key)
}

// Keep the scalar type of each dictionary entry. Decoding untyped JSON
// numbers would turn whole exchange rates into Int and break [String:Double].
// FoundationEssentials has Codable but no PropertyListSerialization.
private enum StoredDefault:Codable {
  case text(String),int(Int),large(Int64),double(Double),flag(Bool),date(Date),data(Data)
  case array([StoredDefault]),object([String:StoredDefault])
  private enum Invalid:Error {case value}
  init(_ value:Any,depth:Int=0)throws{
    guard depth<64 else{throw Invalid.value}
    switch value{
    case let v as String:self = .text(v)
    case let v as Int:self = .int(v)
    case let v as Int64:self = .large(v)
    case let v as Double:self = .double(v)
    case let v as Float:self = .double(Double(v))
    case let v as Bool:self = .flag(v)
    case let v as Date:self = .date(v)
    case let v as Data:self = .data(v)
    case let v as [String:Any]:self = .object(try v.mapValues{try StoredDefault($0,depth:depth+1)})
    case let v as [Any]:self = .array(try v.map{try StoredDefault($0,depth:depth+1)})
    default:throw Invalid.value
    }
  }
  var value:Any {
    switch self{
    case let .text(v):return v
    case let .int(v):return v
    case let .large(v):return v
    case let .double(v):return v
    case let .flag(v):return v
    case let .date(v):return v
    case let .data(v):return v
    case let .array(v):return v.map(\.value)
    case let .object(v):return v.mapValues(\.value)
    }
  }
}

// The host restores a single app-scoped key space before boot. Data stays
// base64 in transit so binary property values survive JSON/localStorage.
final class UserDefaults {
  // Writes already enter the preview's defaults snapshot in set(_:forKey:).
  @discardableResult func synchronize() -> Bool { true }
  static let standard = UserDefaults()
  static let applicationDomain="local.pocketswift.preview"
  fileprivate let prefix: String
  init() { prefix = "" }
  init?(suiteName: String?) {
    prefix = suiteName.map { "\0suite:\($0.utf8.count):" + $0 } ?? ""
  }
  func setValue(_ value: Any?, forKey key: String) { set(value, forKey: key) }
  func set(_ value: Any?, forKey key: String) {
    let name = prefix + key
    switch value {
    case nil: removeObject(forKey: key)
    case let data as Data: storeDefault(name, data.base64EncodedString(), "d")
    case let text as String: storeDefault(name, text, "s")
    case let flag as Bool: storeDefault(name, String(flag), "b")
    case let number as Int: storeDefault(name, String(number), "i")
    case let number as Double: storeDefault(name, String(number), "f")
    case let number as Float: storeDefault(name, String(number), "f")
    case let strings as [String]:
      if let bytes = try? JSONEncoder().encode(strings) {
        storeDefault(name, bytes.base64EncodedString(), "a")
      }
    case let values as [Int]: storeArray(name,values,"I")
    case let values as [Double]: storeArray(name,values,"F")
    case let values as [Bool]: storeArray(name,values,"B")
    case let value?:
      if let bytes=try? JSONEncoder().encode(StoredDefault(value)){
        storeDefault(name,bytes.base64EncodedString(),"p")
      }
    }
  }
  private func storeArray<T:Encodable>(_ name:String,_ values:[T],_ kind:Character) {
    if let bytes=try? JSONEncoder().encode(values){
      storeDefault(name,bytes.base64EncodedString(),kind)
    }
  }
  func removeObject(forKey key: String) { storeDefault(prefix + key, nil, "s") }
  func removePersistentDomain(forName name:String){
    let domain=name==Self.applicationDomain ? "" : "\0suite:\(name.utf8.count):"+name
    for key in preferences.keys where domain.isEmpty ? !key.hasPrefix("\0"):key.hasPrefix(domain){
      storeDefault(key,nil,"s")
    }
  }
  func dictionaryRepresentation()->[String:Any]{
    var values=[String:Any]()
    for name in preferences.keys where prefix.isEmpty ? !name.hasPrefix("\0"):name.hasPrefix(prefix){
      let key=String(name.dropFirst(prefix.count))
      values[key]=object(forKey:key)
    }
    return values
  }
  func value(forKey key:String)->Any? { object(forKey:key) }
  func object(forKey key: String) -> Any? {
    let name = prefix + key
    guard let text = preferences[name] else { return nil }
    switch preferenceTypes[name] {
    case "b": return Bool(text)
    case "i": return Int(text)
    case "f": return Double(text)
    case "d": return Data(base64Encoded: text)
    case "a":
      guard let bytes = Data(base64Encoded: text) else { return nil }
      return try? JSONDecoder().decode([String].self, from: bytes)
    case "I":return Data(base64Encoded:text).flatMap {try? JSONDecoder().decode([Int].self,from:$0)}
    case "F":return Data(base64Encoded:text).flatMap {try? JSONDecoder().decode([Double].self,from:$0)}
    case "B":return Data(base64Encoded:text).flatMap {try? JSONDecoder().decode([Bool].self,from:$0)}
    case "p":return Data(base64Encoded:text).flatMap {try? JSONDecoder().decode(StoredDefault.self,from:$0).value}
    default: return text
    }
  }
  func string(forKey key: String) -> String? { preferences[prefix + key] }
  func stringArray(forKey key: String) -> [String]? { object(forKey: key) as? [String] }
  func array(forKey key:String)->[Any]? { object(forKey:key) as? [Any] }
  func dictionary(forKey key:String)->[String:Any]? { object(forKey:key) as? [String:Any] }
  func data(forKey key: String) -> Data? { object(forKey: key) as? Data }
  func integer(forKey key: String) -> Int { string(forKey: key).flatMap(Int.init) ?? 0 }
  func double(forKey key: String) -> Double { string(forKey: key).flatMap(Double.init) ?? 0 }
  func float(forKey key: String) -> Float { Float(double(forKey: key)) }
  func bool(forKey key: String) -> Bool {
    guard let value = string(forKey: key)?.lowercased() else { return false }
    return value == "true" || value == "yes" || (Double(value) ?? 0) != 0
  }
}
@propertyWrapper struct AppStorage<Value> {
  let key: String
  let initial: Value
  private let decode: (String) -> Value?
  private let encode: (Value) -> String?
  private var rawInteger=false
  private var rawString=false
  init(wrappedValue:Value,_ key:String, store:UserDefaults?=nil) where Value:RawRepresentable, Value.RawValue:LosslessStringConvertible {
    self.key = (store?.prefix ?? "") + key
    initial=wrappedValue
    decode={Value.RawValue($0).flatMap(Value.init(rawValue:))}
    encode={String($0.rawValue)}
    rawInteger=Value.RawValue.self==Int.self
    rawString=Value.RawValue.self==String.self
  }
  init(wrappedValue: Value, _ key: String, store: UserDefaults? = nil) where Value: LosslessStringConvertible {
    self.key = (store?.prefix ?? "") + key
    initial = wrappedValue
    decode = { Value($0) }
    encode = { String($0) }
  }
  init(wrappedValue: Data, _ key: String, store: UserDefaults? = nil) where Value == Data {
    self.key = (store?.prefix ?? "") + key
    initial = wrappedValue
    decode = { Data(base64Encoded: $0) }
    encode = { $0.base64EncodedString() }
  }
  init(wrappedValue: Data? = nil, _ key: String, store: UserDefaults? = nil) where Value == Data? {
    self.key = (store?.prefix ?? "") + key
    initial = wrappedValue
    decode = { .some(Data(base64Encoded: $0)) }
    encode = { $0?.base64EncodedString() }
  }
  init<T:LosslessStringConvertible>(wrappedValue: T? = nil, _ key: String, store: UserDefaults? = nil) where Value == T? {
    self.key = (store?.prefix ?? "") + key
    initial=wrappedValue
    decode={T($0).map{.some($0)}}
    encode={$0.map{String($0)}}
  }
  var wrappedValue: Value {
    get { preferences[key].flatMap(decode) ?? initial }
    nonmutating set {
      let type: Character = Value.self == Bool.self || Value.self == Bool?.self ? "b"
        : Value.self == Int.self || Value.self == Int?.self || rawInteger ? "i"
        : Value.self == Double.self || Value.self == Double?.self ? "f"
        : Value.self == String.self || Value.self == String?.self || rawString ? "s" : "d"
      storeDefault(key, encode(newValue), type)
    }
  }
  var projectedValue: Binding<Value> { Binding(get: { wrappedValue }, set: { wrappedValue = $0 }) }
}
func restoreDefault(_ key: String, _ value: String) {
  // Older offline previews wrote plain strings without a type marker.
  let bytes = value.utf8
  if bytes.starts(with: [0,112,115,58]), let type = bytes.dropFirst(4).first, type<128 {
    preferenceTypes[key] = Character(UnicodeScalar(type))
    preferences[key] = String(decoding:bytes.dropFirst(5), as:UTF8.self)
  } else {
    preferences[key] = value
  }
}
func saveDefaults() {
  for (i, key) in dirty.sorted().enumerated() {
    let record = preferences[key].map { value in
      "\(key.utf16.count):" + key + "\0ps:" + String(preferenceTypes[key] ?? "s") + value
    } ?? "-" + key
    PocketElement(.preference, record).emit(
      0, 0xf100_0000_0000_0000 + UInt64(i))
  }
  dirty.removeAll(keepingCapacity: true)
}

func Button(_ title: String, systemImage: String, action: @escaping () -> Void) -> PocketElement {
  Button(action: action) { Label(title, systemImage: systemImage) }
}
func Label(@ViewBuilder title: () -> Group, @ViewBuilder icon: () -> Group) -> PocketElement {
  Label(LabelStyleConfiguration(title:title(),icon:icon()))
}

@propertyWrapper struct SceneStorage<Value> {
  private let storage: AppStorage<Value>
  init(wrappedValue:Value,_ key:String) where Value:LosslessStringConvertible {
    storage = .init(wrappedValue:wrappedValue,"$scene."+key)
  }
  init(wrappedValue:Value,_ key:String) where Value:RawRepresentable,Value.RawValue:LosslessStringConvertible {
    storage = .init(wrappedValue:wrappedValue,"$scene."+key)
  }
  var wrappedValue: Value {
    get { storage.wrappedValue }
    nonmutating set { storage.wrappedValue=newValue }
  }
  var projectedValue: Binding<Value> {storage.projectedValue}
}
