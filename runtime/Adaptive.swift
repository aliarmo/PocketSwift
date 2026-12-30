struct ModifierContent: Primitive {
  let view: any View
  func emit(_ parent: UInt32, _ key: UInt64) { view.emit(parent, key) }
}
@MainActor @preconcurrency protocol ViewModifier {
  associatedtype Body: View
  typealias Content = ModifierContent
  @ViewBuilder func body(content: Content) -> Body
}
@MainActor @preconcurrency protocol AnimatableModifier:ViewModifier,Animatable {}
@MainActor @preconcurrency protocol EnvironmentalModifier:ViewModifier {
  associatedtype ResolvedModifier:ViewModifier
  func resolve(in environment:EnvironmentValues)->ResolvedModifier
}
extension EnvironmentalModifier{
  func body(content:Content)->some View{content.modifier(resolve(in:environmentValues))}
}
struct EquatableView<Content:View & Equatable>:Primitive{
  let content:Content
  private final class Last{
    var input:Content
    init(_ input:Content){self.input=input}
  }
  func emit(_ parent:UInt32,_ key:UInt64){
    let current=retainObject(key){Last(content)}
    if current.input != content{current.input=content}
    // Re-emit equal input values to attach dynamic properties and update
    // environment-dependent descendants (including SwiftData queries).
    current.input.emit(parent,path(key,0xeca1))
  }
}
extension View where Self:Equatable {
  func equatable()->EquatableView<Self>{EquatableView(content:self)}
}
struct Subview:Primitive,Identifiable {
  let id:UInt64
  fileprivate let view:AnyView
  func emit(_ parent:UInt32,_ key:UInt64){view.emit(parent,path(key,id))}
}
typealias SubviewsCollection=[Subview]
extension Group {
  init<Content:View>(subviews content:Content,@ViewBuilder transform:(SubviewsCollection)->Group){
    let group=content as? Group ?? Group([content])
    let items=group.children.enumerated().map { i,child in
      Subview(id:group.keys?[i] ?? UInt64(i),view:AnyView(child))
    }
    self=transform(items)
  }
}
struct AnyView: Primitive {
  private let content: any View
  private let identity: UInt64
  init<V: View>(_ view: V) {
    content = view
    identity = UInt64(UInt(bitPattern: ObjectIdentifier(V.self)))
  }
  func emit(_ parent: UInt32, _ key: UInt64) { content.emit(parent, path(key, identity)) }
}
@MainActor @preconcurrency protocol LayoutModifier {
  func layoutBody(_ key:UInt64) -> (any View,UInt64)
}
struct ModifiedContent<Content:View,M:ViewModifier>: View, LayoutModifier {
  let content: Content
  let modifier: M
  func layoutBody(_ key:UInt64) -> (any View,UInt64) {
    let scope = path(key, UInt64(UInt(bitPattern: ObjectIdentifier(M.self))))
    let bound=bindProperties(modifier,scope) ?? modifier
    return (bound.body(content:ModifierContent(view:content)),path(scope,.max))
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let (view,child) = layoutBody(key)
    view.emit(parent,child)
  }
  var body: some View { modifier.body(content: ModifierContent(view:content)) }
}
extension View {
  func modifier<M: ViewModifier>(_ modifier: M) -> some View {
    ModifiedContent(content:self, modifier:modifier)
  }
  static func _printChanges() { print("\(Self.self): body evaluated") }
}

// The browser measures actual text, frames and control sizes. Until the first
// selection arrives, no candidate can start a task or present a dialog.
private final class FittingChoice { var selected = -1 }
private struct FitCandidate: Primitive {
  let child: any View
  let active: Bool
  func emit(_ parent: UInt32, _ key: UInt64) {
    let previous = visibleBranch
    visibleBranch = previous && active
    defer { visibleBranch = previous }
    PocketElement(.candidate, active ? "1" : "0", child).emit(parent, key)
  }
}
struct ViewThatFits: Primitive {
  let axes: Axis.Set
  let alternatives: [any View]
  init(in axes: Axis.Set = [.horizontal,.vertical], @ViewBuilder content: () -> Group) {
    self.axes = axes
    alternatives = content().children
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    guard !alternatives.isEmpty else { return }
    let state = retainObject(key) { FittingChoice() }
    let choices = Group(alternatives.indices.map { index in
      FitCandidate(child: alternatives[index], active: index == state.selected)
    })
    PocketElement(.fitting, String(axes.rawValue), choices) { event in
      state.selected = Int(event.x)
    }.emit(parent, key)
  }
}

struct VStackLayout {
  var alignment: HorizontalAlignment = .center
  var spacing: CGFloat? = nil
}
struct HStackLayout {
  var alignment: VerticalAlignment = .center
  var spacing: CGFloat? = nil
}
struct AnyLayout {
  private let stack: (Group) -> PocketElement
  init(_ layout: VStackLayout) {
    stack = { children in
      PocketElement(.v, "\(layout.alignment.rawValue) \(layout.spacing ?? 8)", children)
    }
  }
  init(_ layout: HStackLayout) {
    stack = { children in
      PocketElement(.h, "\(layout.spacing ?? 8) \(layout.alignment.rawValue)", children)
    }
  }
  func callAsFunction(@ViewBuilder content: () -> Group) -> PocketElement { stack(content()) }
}
