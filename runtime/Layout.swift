struct ProposedViewSize: Equatable {
  var width: CGFloat?
  var height: CGFloat?
  static let unspecified = Self(width:nil, height:nil)
  static let zero = Self(CGSize.zero)
  static let infinity = Self(width:.infinity,height:.infinity)
  init(width: CGFloat?, height: CGFloat?) {
    self.width = width
    self.height = height
  }
  init(_ size: CGSize) { self.init(width:size.width, height:size.height) }
  func replacingUnspecifiedDimensions(by size: CGSize = CGSize(width:10, height:10)) -> CGSize {
    CGSize(width:width ?? size.width, height:height ?? size.height)
  }
}

extension Alignment {
  var horizontal: HorizontalAlignment {
    switch self {
    case .leading, .topLeading, .bottomLeading: return .leading
    case .trailing, .topTrailing, .bottomTrailing: return .trailing
    default: return .center
    }
  }
  var vertical: VerticalAlignment {
    switch self {
    case .top, .topLeading, .topTrailing: return .top
    case .bottom, .bottomLeading, .bottomTrailing: return .bottom
    default: return .center
    }
  }
}
struct ViewSpacing {
  func distance(to other: ViewSpacing, along axis: Axis) -> CGFloat { 8 }
}

private final class LayoutSize {
  var measured: CGSize?
  func update(_ event: Event) {
    if event.phase == 6 { measured = CGSize(width:event.x,height:event.y) }
  }
}
struct ViewDimensions {
  let width,height:CGFloat
  subscript(_ guide:HorizontalAlignment)->CGFloat{
    switch guide{case .leading:return 0;case .center:return width/2;case .trailing:return width}
  }
  subscript(_ guide:VerticalAlignment)->CGFloat{
    switch guide{case .top:return 0;case .center:return height/2;default:return height}
  }
}
// Modifiers between a view and its stack are transparent to an alignment
// guide. Only the innermost stack asking for that guide evaluates it.
var enclosingStack:(Kind,String)?
struct GuidedView:Primitive {
  let view:any View
  var horizontalGuide:HorizontalAlignment?
  var verticalGuide:VerticalAlignment?
  var horizontal:((ViewDimensions)->CGFloat)?
  var vertical:((ViewDimensions)->CGFloat)?
  func alignmentGuide(_ guide:HorizontalAlignment,computeValue:@escaping(ViewDimensions)->CGFloat)->GuidedView {
    var copy=self
    copy.horizontalGuide=guide
    copy.horizontal={$0[guide]-computeValue($0)}
    return copy
  }
  func alignmentGuide(_ guide:VerticalAlignment,computeValue:@escaping(ViewDimensions)->CGFloat)->GuidedView {
    var copy=self
    copy.verticalGuide=guide
    copy.vertical={$0[guide]-computeValue($0)}
    return copy
  }
  func emit(_ parent:UInt32,_ key:UInt64){
    let (kind,value)=enclosingStack ?? (.z,"center")
    var h:HorizontalAlignment?,v:VerticalAlignment?
    if kind == .v {
      h=value.hasPrefix("leading ") ? .leading:value.hasPrefix("trailing ") ? .trailing:.center
    } else if kind == .h {
      v=value.split(separator:" ").last.flatMap{VerticalAlignment(rawValue:String($0))}
    } else {
      let alignment=value.lowercased()
      h=alignment.hasSuffix("leading") ? .leading:alignment.hasSuffix("trailing") ? .trailing:.center
      v=alignment.hasPrefix("top") ? .top:alignment.hasPrefix("bottom") ? .bottom:.center
    }
    let useX=horizontalGuide != nil && horizontalGuide==h
    let useY=verticalGuide != nil && verticalGuide==v
    guard useX || useY else{view.emit(parent,key);return}
    let size=retainObject(path(key,0xa11c)){LayoutSize()}
    let measured=size.measured ?? .zero
    let dimensions=ViewDimensions(width:measured.width,height:measured.height)
    // Alignment closures in flow layouts often share row offsets. Evaluate
    // them exactly once, in declaration order, after each measurement pass.
    let x=useX ? horizontal?(dimensions) ?? 0:0
    let y=useY ? vertical?(dimensions) ?? 0:0
    let leading=kind == .z && h == .leading && v == .top
    PocketElement(.effect,"guide \(x) \(y) \(leading ? 1:0)",view,size.update).emit(parent,key)
  }
}
extension View {
  func alignmentGuide(_ guide:HorizontalAlignment,computeValue:@escaping(ViewDimensions)->CGFloat)->GuidedView{
    GuidedView(view:self).alignmentGuide(guide,computeValue:computeValue)
  }
  func alignmentGuide(_ guide:VerticalAlignment,computeValue:@escaping(ViewDimensions)->CGFloat)->GuidedView{
    GuidedView(view:self).alignmentGuide(guide,computeValue:computeValue)
  }
}
private struct Placement {
  let point: CGPoint
  let anchor: UnitPoint
  let proposal: ProposedViewSize
}
protocol LayoutValueKey {
  associatedtype Value
  static var defaultValue: Value { get }
}
private struct LayoutValue: Primitive {
  let id: ObjectIdentifier
  let value: Any
  let content: any View
  func emit(_ parent:UInt32,_ key:UInt64){content.emit(parent,key)}
}
extension View {
  func layoutValue<K:LayoutValueKey>(key:K.Type,value:K.Value)->some View {
    LayoutValue(id:ObjectIdentifier(key),value:value,content:self)
  }
}
final class LayoutSubview {
  private let values:[ObjectIdentifier:Any]
  subscript<K:LayoutValueKey>(_ key:K.Type)->K.Value {
    values[ObjectIdentifier(key)] as? K.Value ?? K.defaultValue
  }
  private let size: LayoutSize
  fileprivate let key: UInt64
  fileprivate let view: any View
  private var placement: Placement?
  private var requestedIdeal:CGSize?
  fileprivate init(_ view: any View, key: UInt64,values:[ObjectIdentifier:Any]) {
    self.values=values
    self.key = key
    self.view = view
    self.size = retainObject(path(key,0x10a2)) { LayoutSize() }
  }
  var spacing: ViewSpacing { .init() }
  var priority: Double { 0 }
  func sizeThatFits(_ proposal: ProposedViewSize) -> CGSize {
    let ideal = size.measured ?? CGSize(width:10,height:10)
    if proposal == .unspecified {requestedIdeal=ideal}
    let width = min(ideal.width,proposal.width ?? ideal.width)
    return CGSize(width:width,height:min(ideal.height,proposal.height ?? ideal.height))
  }
  func place(at position: CGPoint, anchor: UnitPoint = .topLeading, proposal: ProposedViewSize) {
    placement = Placement(point:position,anchor:anchor,proposal:proposal)
  }
  fileprivate func emit(_ parent: UInt32) {
    let fields: String
    if let p = placement {
      // A flow layout commonly passes sizeThatFits(.unspecified) straight
      // back to place(). Pinning the slot to the 10 pt bootstrap value
      // would prevent ResizeObserver from ever seeing the actual content.
      // Keep intrinsic axes measurable after text or font changes too.
      let w = p.proposal.width == requestedIdeal?.width ? -1 : p.proposal.width ?? -1
      let h = p.proposal.height == requestedIdeal?.height ? -1 : p.proposal.height ?? -1
      fields = "\(p.point.x) \(p.point.y) \(p.anchor.x) \(p.anchor.y) \(w) \(h)"
    } else {
      fields = "hidden"
    }
    PocketElement(.effect,"slotLayout "+fields,view,size.update).emit(parent,key)
  }
}
typealias LayoutSubviews = [LayoutSubview]
protocol Layout {
  associatedtype Cache = Void
  typealias Subviews = LayoutSubviews
  func makeCache(subviews: Subviews) -> Cache
  func updateCache(_ cache: inout Cache, subviews: Subviews)
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache) -> CGSize
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Cache)
}
extension Layout where Cache == Void {
  func makeCache(subviews: Subviews) {}
}
extension Layout {
  func updateCache(_ cache: inout Cache, subviews: Subviews) { cache = makeCache(subviews:subviews) }
  func callAsFunction(@ViewBuilder content: () -> Group) -> some View {
    CustomLayout(layout:self,children:content())
  }
}

private struct LayoutSlots: Primitive {
  let items: LayoutSubviews
  func emit(_ parent: UInt32, _ key: UInt64) {
    for item in items { item.emit(parent) }
  }
}
private final class LayoutState<L: Layout> {
  let size = LayoutSize()
  var cache: L.Cache
  init(_ layout: L, _ children: LayoutSubviews) { cache = layout.makeCache(subviews:children) }
}

// Flatten Group and ForEach like a built-in stack. Measure each actual
// child once per size change. Never clone a view or run its actions merely
// to obtain an ideal size. Placement and cache logic stay in Swift.
private struct CustomLayout<L: Layout>: Primitive {
  let layout: L
  let children: Group
  private func collect(_ view: any View, _ key: UInt64, _ items: inout LayoutSubviews,
                       _ modifiers: [PocketElement] = [], _ values:[ObjectIdentifier:Any] = [:]) {
    // Read layout traits before placement, including those supplied by
    // a custom ViewModifier. Expand the modifier once and reuse its body.
    if let item = view as? LayoutValue {
      var next=values
      if next[item.id] == nil { next[item.id]=item.value }
      collect(item.content,key,&items,modifiers,next)
    } else if let modifier = view as? any LayoutModifier {
      let (body,child)=modifier.layoutBody(key)
      collect(body,child,&items,modifiers,values)
    } else if let content = view as? ModifierContent {
      collect(content.view,key,&items,modifiers,values)
    } else if let group = view as? Group {
      for i in group.children.indices {
        collect(group.children[i],path(key,group.keys?[i] ?? UInt64(i)),&items,modifiers,values)
      }
    } else if let rows = view as? RangeRows {
      for i in rows.data {
        let id = UInt64(bitPattern:Int64(i[keyPath:rows.id]))
        collect(rows.content(i),path(key,id),&items,modifiers,values)
      }
    } else if var element = view as? PocketElement, let child=element.children,
              [.frame,.flexible,.minimum,.padding,.wide,.font,.color,.opacity,.scale,.rotation,.offset].contains(element.kind)
                || (element.kind == .effect && (element.value.hasPrefix("fit") || element.value.hasPrefix("fill") || element.value.hasPrefix("zIndex "))) {
      // Modifiers on a ForEach apply to each child. Treating the wrapper as
      // a single subview collapses tiled layouts into one overlapping slot.
      element.children=nil
      collect(child,key,&items,modifiers+[element],values)
    } else if !(view is EmptyView) {
      var content=view
      for var wrapper in modifiers.reversed() {
        wrapper.children=content
        content=wrapper
      }
      items.append(LayoutSubview(content,key:key,values:values))
    }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    var items: LayoutSubviews = []
    collect(children,path(key,0x10a0),&items)
    let state = retainObject(path(key,0x10a1)) { LayoutState(layout,items) }
    layout.updateCache(&state.cache,subviews:items)
    let measured = state.size.measured
    let proposal = ProposedViewSize(width:measured?.width ?? viewport.width,
      height:measured == nil ? viewport.height : measured.flatMap { $0.height > 0 ? $0.height : nil })
    let size = layout.sizeThatFits(proposal:proposal,subviews:items,cache:&state.cache)
    layout.placeSubviews(in:CGRect(origin:.zero,size:size),proposal:proposal,
                         subviews:items,cache:&state.cache)
    PocketElement(.effect,"layoutRoot \(size.width) \(size.height)",LayoutSlots(items:items),state.size.update)
      .emit(parent,key)
  }
}
