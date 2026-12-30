// Scroll position IDs must remain typed until the Swift binding fires.
// A DOM number cannot safely round-trip a 64-bit hash or a UUID.
private var positionAction: ((AnyHashable) -> (() -> Void)?)?

func scrollItem(
  _ key: UInt64, _ view: any View, _ value: @autoclosure () -> AnyHashable?
) -> PocketElement {
  if let action = positionAction, let id = value(), let select = action(id) {
    return PocketElement(.effect, "scrollID \(key) bound", view) { _ in select() }
  }
  return PocketElement(.effect, "scrollID \(key)", view)
}

private struct ScrollBinding<ID: Hashable>: Primitive {
  let content: any View
  let selection: Binding<ID?>
  let anchor: UnitPoint?

  func emit(_ parent: UInt32, _ key: UInt64) {
    let was = inScrollReader
    let previous = positionAction
    inScrollReader = true
    positionAction = { candidate in
      guard let id = candidate.base as? ID else { return nil }
      return { if selection.wrappedValue != id { selection.wrappedValue = id } }
    }
    defer {
      inScrollReader = was
      positionAction = previous
    }
    let id = selection.wrappedValue.map { String(scrollIndex($0)) } ?? "none"
    let point = anchor ?? .center
    PocketElement(.effect, "scrollPosition \(id) \(point.x) \(point.y)", content).emit(parent, key)
  }
}

protocol ScrollTargetBehavior {var rawValue:String{get}}
struct AnyScrollTargetBehavior:ScrollTargetBehavior {
  let rawValue:String
  fileprivate init(rawValue:String){self.rawValue=rawValue}
  init(_ behavior:some ScrollTargetBehavior){rawValue=behavior.rawValue}
}
extension ScrollTargetBehavior where Self==AnyScrollTargetBehavior {
  static var paging:Self{Self(rawValue:"paging")}
  static var viewAligned:Self{Self(rawValue:"viewAligned")}
}
enum ScrollTransitionConfiguration: String { case interactive, animated, identity }
enum ScrollTransitionPhase {
  case topLeading, identity, bottomTrailing
  var value: Double { self == .identity ? 0 : self == .topLeading ? -1 : 1 }
  var isIdentity: Bool { self == .identity }
}

struct ScrollVisualEffect {
  private var alpha: Double = 1
  private var sx: Double = 1
  private var sy: Double = 1
  private var dx: Double = 0
  private var dy: Double = 0
  func opacity(_ opacity: Double) -> Self {
    var result = self
    result.alpha *= opacity
    return result
  }
  func scaleEffect(_ scale: CGFloat) -> Self { scaleEffect(x: scale, y: scale) }
  func scaleEffect(x: CGFloat, y: CGFloat) -> Self {
    var result = self
    result.sx *= x
    result.sy *= y
    return result
  }
  func offset(x: CGFloat = 0, y: CGFloat = 0) -> Self {
    var result = self
    result.dx += x
    result.dy += y
    return result
  }
  fileprivate var fields: String { "\(alpha) \(sx) \(sy) \(dx) \(dy)" }
}

extension View {
  func defaultScrollAnchor(_ anchor:UnitPoint?)->PocketElement{
    PocketElement(.effect,"scrollAnchor initial \(anchor?.x ?? 0) \(anchor?.y ?? 0)",self)
  }
  func scrollPosition<ID: Hashable>(id: Binding<ID?>, anchor: UnitPoint? = nil) -> some View {
    ScrollBinding(content: self, selection: id, anchor: anchor)
  }
  func scrollTargetBehavior(_ behavior:some ScrollTargetBehavior) -> PocketElement {
    PocketElement(.effect, "scrollBehavior " + behavior.rawValue, self)
  }
  func scrollTargetLayout(isEnabled: Bool = true) -> PocketElement {
    PocketElement(.effect, "scrollLayout " + (isEnabled ? "on" : "off"), self)
  }
  func scrollClipDisabled(_ disabled: Bool = true) -> PocketElement {
    PocketElement(.effect, "scrollClip " + (disabled ? "off" : "on"), self)
  }
  func scrollDisabled(_ disabled:Bool)->PocketElement{
    PocketElement(.effect,"scrollDisabled \(disabled ? 1:0)",self)
  }
  func scrollTransition(
    _ configuration: ScrollTransitionConfiguration = .interactive, axis: Axis? = nil,
    transition: (ScrollVisualEffect, ScrollTransitionPhase) -> ScrollVisualEffect
  ) -> PocketElement {
    scrollTransition(topLeading: configuration, bottomTrailing: configuration, axis: axis,
                     transition: transition)
  }
  func scrollTransition(
    topLeading: ScrollTransitionConfiguration, bottomTrailing: ScrollTransitionConfiguration,
    axis: Axis? = nil, transition: (ScrollVisualEffect, ScrollTransitionPhase) -> ScrollVisualEffect
  ) -> PocketElement {
    let origin = ScrollVisualEffect()
    let center = transition(origin, .identity)
    let start = topLeading == .identity ? center : transition(origin, .topLeading)
    let end = bottomTrailing == .identity ? center : transition(origin, .bottomTrailing)
    let direction = axis == .horizontal ? "x" : axis == .vertical ? "y" : "auto"
    return PocketElement(.effect, "scrollEffect \(direction) \(start.fields) \(center.fields) \(end.fields)", self)
  }
}

enum ScrollPhase:Int {case idle,tracking,interacting,decelerating,animating
  var isScrolling:Bool{self != .idle}
}
struct ScrollGeometry:Equatable{
  var contentOffset:CGPoint
  var contentSize:CGSize
  var contentInsets:EdgeInsets
  var containerSize:CGSize
  var visibleRect:CGRect{CGRect(origin:contentOffset,size:containerSize)}
  var bounds:CGRect{visibleRect}
}
private final class ScrollSamples<T>{
  var size=CGSize.zero
  var previous:T?
}
private struct ScrollObserver<Value:Equatable>:Primitive{
  let view:any View
  let sample:(ScrollGeometry)->Value
  let changed:(Value,Value)->Void
  func emit(_ parent:UInt32,_ key:UInt64){
    let state=retainObject(key){ScrollSamples<Value>()}
    PocketElement(.effect,"scrollObserve geometry",view){event in
      if event.phase==23{state.size=CGSize(width:event.x,height:event.y);return}
      let geometry=ScrollGeometry(contentOffset:CGPoint(x:event.x,y:event.y),
        contentSize:CGSize(width:event.startX,height:event.startY),contentInsets:EdgeInsets(),containerSize:state.size)
      let value=sample(geometry),old=state.previous
      state.previous=value
      if let old,old != value{changed(old,value)}
    }.emit(parent,key)
  }
}
extension View{
  func onScrollGeometryChange<T:Equatable>(for type:T.Type,of transform:@escaping (ScrollGeometry)->T,
      action:@escaping (T,T)->Void)->some View{
    ScrollObserver(view:self,sample:transform,changed:action)
  }
  func onScrollPhaseChange(_ action:@escaping (ScrollPhase,ScrollPhase)->Void)->PocketElement{
    PocketElement(.effect,"scrollObserve phase",self){event in
      guard let old=ScrollPhase(rawValue:Int(event.x)),let new=ScrollPhase(rawValue:Int(event.y)),old != new else{return}
      action(old,new)
    }
  }
}
enum ScrollBounceBehavior {case automatic,always,basedOnSize}
extension View {
  func onScrollVisibilityChange(threshold:Double=0.5,_ action:@escaping(Bool)->Void)->PocketElement{
    let fraction=threshold.isFinite ? max(0,min(1,threshold)):0.5
    return PocketElement(.effect,"scrollVisibility \(fraction)",self){event in action(event.x>0)}
  }
  func scrollBounceBehavior(_ behavior:ScrollBounceBehavior,axes:Axis.Set = [.vertical,.horizontal])->PocketElement{
    PocketElement(.effect,"scrollBounce \(behavior) \(axes.rawValue)",self)
  }
}
