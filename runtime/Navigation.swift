// Value destinations belong to one stack, and are resolved from the latest
// view tree. Retained hidden pages keep their controls, scroll and State.
enum StackNavigationViewStyle {
  case stack, columns, automatic
  init(){ self = .stack }
}
func DoubleColumnNavigationViewStyle()->StackNavigationViewStyle{.columns}
enum AnyNavigationTransition:String {
  case automatic,crossFade
  init(_ transition:Self){self=transition}
}
extension View {
  func navigationTransition(_ transition:AnyNavigationTransition)->PocketElement{
    PocketElement(.effect,"navigationTransition "+transition.rawValue,self)
  }
}
private enum LegacyStyleKey:EnvironmentKey{
  static let defaultValue=StackNavigationViewStyle.automatic
}
extension EnvironmentValues {
  fileprivate var legacyNavigationStyle:StackNavigationViewStyle {
    get{self[LegacyStyleKey.self]}
    set{self[LegacyStyleKey.self]=newValue}
  }
}
enum SearchFieldPlacement:Equatable {
  enum NavigationBarDrawerDisplayMode {case automatic,always}
  case automatic,sidebar,toolbar,navigationBarDrawer(displayMode:NavigationBarDrawerDisplayMode = .automatic)
  static var navigationBarDrawer:Self{.navigationBarDrawer()}
}
extension View {
  func navigationViewStyle(_ style:StackNavigationViewStyle)->some View{
    environment(\.legacyNavigationStyle,style)
  }
}
struct NavigationView:View {
  private let columns:Group
  @Environment(\.legacyNavigationStyle) private var style
  @Environment(\.horizontalSizeClass) private var sizeClass
  init(@ViewBuilder content:()->Group){columns=content()}
  var body: some View {
    let count=columns.children.count
    if (2...3).contains(count) && style != .stack && sizeClass == .regular {
      let slots=LegacyColumn.linked(columns.children)
      let sidebar=min(320,viewport.width * (count==3 ? 0.235:0.34))
      let middle=count==3 ? min(320,viewport.width * 0.34):0
      let detail=viewport.width-sidebar-middle-CGFloat(count-1)
      HStack(spacing:0) {
        ForEach(0..<count,id:\.self){index in
          if index>0{Divider()}
          if index==count-1{
            slots[index].environment(\.horizontalSizeClass,detail<600 ? .compact:.regular)
              .frame(maxWidth:.infinity,maxHeight:.infinity)
          }else{
            slots[index].environment(\.horizontalSizeClass,.compact).frame(width:index==0 ? sidebar:middle)
          }
        }
      }
    } else if (2...3).contains(count),let first=columns.children.first{
      NavigationStack { Group([first]) }
    } else {
      NavigationStack { columns }
    }
  }
}
// Columns emit from leading to trailing in a single pass. Resolve links in
// the source column and pass the current destination to the next column
// before its emission. Only the trailing column pushes additional pages.
private final class LegacyColumn:Primitive {
  var page:Group
  var next:LegacyColumn?
  var identity:UInt64=0
  var activation:Binding<Bool>?
  init(_ root:Group){page=root}
  static func linked(_ children:[any View])->[LegacyColumn]{
    let result=children.map{LegacyColumn(Group([$0]))}
    for i in 1..<result.count{result[i-1].next=result[i]}
    return result
  }
  func emit(_ parent:UInt32,_ key:UInt64){
    let stack=NavigationStack{page}.forwarding(to:next)
    let scope=path(key,identity)
    if let activation{
      withDismissal(DismissAction(action:{activation.wrappedValue=false})){stack.emit(parent,scope)}
    }else{stack.emit(parent,scope)}
  }
}
// Some lists recreate every UUID on every render. Only retain a direct
// destination across that churn when the same label still occupies the
// same slot. In particular, deleting the selected row must pop its page.
private struct LinkSnapshot {
  let index:Int
  let count:Int
  let title:String
  let make:()->Group
}
private enum Hop: Hashable {
  case link(UInt64,LinkSnapshot? = nil)
  case value(AnyHashable)
  static func == (lhs:Self,rhs:Self)->Bool{
    switch (lhs,rhs){
    case let (.link(a,_),.link(b,_)):return a==b
    case let (.value(a),.value(b)):return a==b
    default:return false
    }
  }
  func hash(into hasher:inout Hasher){
    switch self{
    case let .link(key,_):hasher.combine(0);hasher.combine(key)
    case let .value(value):hasher.combine(1);hasher.combine(value)
    }
  }
}
struct NavigationPath:Equatable {
  fileprivate var values: [AnyHashable] = []
  init() {}
  init<S: Sequence>(_ elements: S) where S.Element: Hashable {
    values = elements.map(AnyHashable.init)
  }
  var count: Int { values.count }
  var isEmpty: Bool { values.isEmpty }
  mutating func append<T: Hashable>(_ value: T) { values.append(AnyHashable(value)) }
  mutating func removeLast(_ count: Int = 1) { values.removeLast(count) }
}
private final class Route {
  let path: Binding<[Hop]>
  let depth: Int
  let bars = NavigationBars()
  var destination: Group?
  var linkCount=0
  var hasReplacement=false
  var activation: Binding<Bool>?
  var column=false
  var resolvers: [(AnyHashable) -> Group?] = []
  init(_ path: Binding<[Hop]>, _ depth: Int) {
    self.path = path
    self.depth = depth
  }
  func push(_ hop: Hop) {
    path.wrappedValue = Array(path.wrappedValue.prefix(depth)) + [hop]
  }
  func activate(_ hop:Hop,when active:Binding<Bool>){
    let hops=path.wrappedValue
    if active.wrappedValue && (hops.count==depth || column && hops.first != hop){push(hop)}
    if path.wrappedValue.dropFirst(depth).first==hop {
      activation=active
      if !active.wrappedValue {path.wrappedValue=Array(hops.prefix(depth))}
    }
  }
  func pop() { path.wrappedValue = Array(path.wrappedValue.prefix(max(0, depth - 1))) }
}
private var route: Route?
struct NavigationStack: View {
  @State private var stack: [Hop] = []
  private var sidebarBack: (() -> Void)?
  private var nextColumn:LegacyColumn?
  fileprivate func forwarding(to column:LegacyColumn?)->Self{
    var copy=self
    copy.nextColumn=column
    return copy
  }
  func returningToSidebar(_ action:@escaping ()->Void) -> Self {
    var copy=self
    copy.sidebarBack=action
    return copy
  }
  private let external: Binding<[Hop]>?
  let content: Group
  init(@ViewBuilder root: () -> Group) {
    content = root()
    external = nil
  }
  init<T: Hashable>(path: Binding<[T]>, @ViewBuilder root: () -> Group) {
    content = root()
    external = Binding(
      get: { path.wrappedValue.map { .value(AnyHashable($0)) } },
      set: { items in
        path.wrappedValue = items.compactMap { item in
          if case .value(let value) = item { return value.base as? T }
          return nil
        }
      })
  }
  init(path: Binding<NavigationPath>, @ViewBuilder root: () -> Group) {
    content = root()
    external = Binding(
      get: { path.wrappedValue.values.map { .value($0) } },
      set: { items in
        path.wrappedValue.values = items.compactMap {
          if case .value(let v) = $0 { return v }
          return nil
        }
      })
  }
  var body: some View {
    PocketElement(.navigation, "", Pages(stack: pathBinding, content: content, sidebarBack:sidebarBack,next:nextColumn))
  }
  // Value destinations can coexist with links that present a view directly.
  // An external [T] cannot encode the latter, so keep only that suffix here.
  private var pathBinding:Binding<[Hop]> {
    guard let external else{return $stack}
    return Binding(get:{external.wrappedValue+self.stack},set:{items in
      let cut=items.firstIndex{if case .link=$0{return true};return false} ?? items.endIndex
      external.wrappedValue=Array(items.prefix(cut))
      self.stack=Array(items.dropFirst(cut))
    })
  }
  private struct Pages: Primitive {
    let stack: Binding<[Hop]>
    let content: Group
    let sidebarBack: (() -> Void)?
    let next:LegacyColumn?
    func emit(_ parent: UInt32, _ key: UInt64) {
      let saved = route
      let appeared = visibleBranch
      defer {
        route = saved
        visibleBranch = appeared
      }
      var hops = stack.wrappedValue
      // A pushed page can contain its own NavigationStack. Once that
      // stack pushes again only its back button should remain active.
      if appeared && !hops.isEmpty && next==nil { saved?.bars.hideBack = true }
      var activation:Binding<Bool>?
      var page = content
      var pageKey = key
      var resolvers: [(AnyHashable) -> Group?] = []
      for depth in 0..<64 {
        let current = Route(stack, depth)
        current.column=next != nil
        route = current
        current.resolvers = resolvers
        let pop = { [stack,activation] in
          activation?.wrappedValue=false
          stack.wrappedValue = Array(stack.wrappedValue.prefix(max(0,depth - 1)))
        }
        if depth > 0 { current.bars.back = Button("‹ Back",action:pop) }
        else if let sidebarBack {current.bars.back = Button("Back",systemImage:"chevron.left",action:sidebarBack)}
        // Resolve the title and toolbar preferences during the same pass as
        // the page. Layout places the resulting bars above/below the content.
        let contents = Group([page, current.bars])
        visibleBranch = appeared && (next != nil || depth == hops.count)
        let dismiss =
          depth == 0 ? environmentValues.dismiss : DismissAction(action:pop)
        withEditScope(path(pageKey, 0xeda1)) {
          withDismissal(dismiss) {
            if depth>0 {
              let bars=current.bars
              PocketElement(.page,"pushed",contents){event in
                if event.phase==0 && !bars.hideBack{pop()}
              }.emit(parent,pageKey)
            }else{PocketElement(.page,"",contents).emit(parent,pageKey)}
          }
        }
        resolvers = current.resolvers
        if let active=current.activation {
          hops=stack.wrappedValue
          activation=active
        }else{activation=nil}
        guard hops.indices.contains(depth) else { return }
        let hop = hops[depth]
        if case .value(let value) = hop {
          for resolve in resolvers.reversed() {
            if let result = resolve(value) {
              current.destination = result
              break
            }
          }
        }
        if current.destination==nil,current.hasReplacement,case let .link(source,backup?)=hop,
           current.linkCount==backup.count{
          let snapshot=retainObject(path(source,0xa9c1)){MountedDestination(backup.make())}
          current.destination=snapshot.view
        }
        guard let destination = current.destination else {
          stack.wrappedValue = Array(hops.prefix(depth))
          return
        }
        if let next{
          next.page=destination
          next.identity=stableHash(hop)
          next.activation=activation
          return
        }
        page = destination
        pageKey = path(pageKey, stableHash(hop))
      }
    }
  }
}
private final class MountedDestination {
  let view: Group
  init(_ view: Group) { self.view = view }
}
var insideList=false
struct NavigationLink: Primitive {
  private var keepDestination = false
  func _pocketKeepDestination() -> Self {
    var result = self
    result.keepDestination = true
    return result
  }
  private(set) var label: Group
  // An EmptyView link with a content shape under a custom row makes the
  // visible sibling the accessible label. Retain List's automatic action
  // for a hidden link. Never promote programmatic bindings.
  static func rowLink(_ content:(any View)?)->NavigationLink? {
    guard let group=content as? Group,group.children.count==2 else{return nil}
    for i in 0..<2 {
      guard let wrapper=group.children[i] as? PocketElement,
        (wrapper.kind == .opacity && Double(wrapper.value)==0) || wrapper.kind == .contentShape,
        var link=wrapper.children as? NavigationLink,link.active==nil,
        link.label.children.allSatisfy({$0 is EmptyView}) else{continue}
      link.label=Group([group.children[1-i]])
      return link
    }
    return nil
  }
  let destination: (() -> Group)?
  let value: AnyHashable?
  private var active:Binding<Bool>?
  private var onSelect:(()->Void)?
  func selecting(_ update:@escaping ()->Void)->Self {
    var link=self
    link.onSelect=update
    return link
  }
  init(isActive:Binding<Bool>,@ViewBuilder destination:@escaping ()->Group,@ViewBuilder label:()->Group) {
    self.init(destination:destination,label:label)
    active=isActive
  }
  init<Destination:View>(destination:Destination,isActive:Binding<Bool>,@ViewBuilder label:()->Group){
    self.init(isActive:isActive,destination:{destination},label:label)
  }
  init<Tag:Hashable>(tag:Tag,selection:Binding<Tag?>,@ViewBuilder destination:@escaping ()->Group,
                     @ViewBuilder label:()->Group){
    let selected=Binding<Bool>(get:{selection.wrappedValue==tag},set:{value in
      if value{selection.wrappedValue=tag}
      else if selection.wrappedValue==tag{selection.wrappedValue=nil}
    })
    self.init(isActive:selected,destination:destination,label:label)
  }
  init(_ title: String, @ViewBuilder destination: @escaping () -> Group) {
    label = Group([Text(title)])
    self.destination = destination
    value = nil
  }
  init(@ViewBuilder destination: @escaping () -> Group, @ViewBuilder label: () -> Group) {
    self.label = label()
    self.destination = destination
    value = nil
  }
  @_disfavoredOverload
  init<Destination:View>(destination:@escaping ()->Destination,@ViewBuilder label:()->Group){
    self.label=label()
    self.destination={Group([destination()])}
    value=nil
  }
  init<Destination:View>(destination:Destination, @ViewBuilder label: () -> Group) {
    self.label=label()
    self.destination={Group([destination])}
    value=nil
  }
  init<Destination:View>(_ title:String, destination:Destination) {
    self.init(destination:destination){Text(title)}
  }
  init<T: Hashable>(_ title: String, value: T) {
    label = Group([Text(title)])
    destination = nil
    self.value = AnyHashable(value)
  }
  init<T: Hashable>(value: T, @ViewBuilder label: () -> Group) {
    self.label = label()
    destination = nil
    self.value = AnyHashable(value)
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let value, let row = selectedListLink(value,label) {
      row.emit(parent,key)
      return
    }
    guard let route else {
      label.emit(parent, key)
      return
    }
    let hop = value.map(Hop.value) ?? .link(key)
    let index=route.linkCount
    route.linkCount+=1
    if let active {route.activate(hop,when:active)}
    if let destination {
      let hops = route.path.wrappedValue
      if hops.indices.contains(route.depth), hops[route.depth] == hop {
        if keepDestination {
          let mounted = retainObject(path(key, 0xa9c1)) { MountedDestination(destination()) }
          route.destination = mounted.view
        } else {
          route.destination = destination()
        }
      }else if hops.indices.contains(route.depth),case let .link(_,backup?)=hops[route.depth],
               index==backup.index,active==nil,value==nil{
        route.hasReplacement=controlTitle(label,evaluateBody:false)==backup.title
      }
    }
    // Programmatic links with an empty label register the destination,
    // but have neither a visible button nor a hit target.
    if label.children.allSatisfy({$0 is EmptyView}){return}
    let button=PocketElement(.button, "navigation", label) { _ in
      onSelect?()
      active?.wrappedValue=true
      if active==nil,!route.column,case .link=hop,let destination{
        let title=controlTitle(label,evaluateBody:false)
        let snapshot=title.isEmpty ? nil:LinkSnapshot(index:index,count:route.linkCount,title:title,make:destination)
        route.push(.link(key,snapshot))
      }else{route.push(hop)}
    }
    if route.column{
      let selected=route.path.wrappedValue.first==hop
      PocketElement(.effect,selected ? "selection selected":"selection normal",button).emit(parent,key)
    }else{button.emit(parent,key)}
  }
}
private struct PresentedDestination:Primitive {
  let view:any View
  let active:Binding<Bool>
  let destination:()->Group
  func emit(_ parent:UInt32,_ key:UInt64){
    let hop=Hop.link(path(key,0x1e97))
    if let route {
      route.activate(hop,when:active)
      if route.path.wrappedValue.dropFirst(route.depth).first==hop {
        route.destination=destination()
      }
    }
    view.emit(parent,key)
  }
}
private struct Destination<T: Hashable>: Primitive {
  let view: any View
  let build: (T) -> Group
  func emit(_ parent: UInt32, _ key: UInt64) {
    route?.resolvers.append { value in
      guard let match = value.base as? T else { return nil }
      return build(match)
    }
    view.emit(parent, key)
  }
}
extension View {
  func navigationDestination(isPresented:Binding<Bool>,@ViewBuilder destination:@escaping ()->Group)->some View {
    PresentedDestination(view:self,active:isPresented,destination:destination)
  }
  func navigationDestination<T:Hashable>(item:Binding<T?>,@ViewBuilder destination:@escaping (T)->Group)->some View {
    let active=Binding(get:{item.wrappedValue != nil},set:{if !$0 {item.wrappedValue=nil}})
    return PresentedDestination(view:self,active:active,destination:{
      item.wrappedValue.map(destination) ?? Group([])
    })
  }
  @_disfavoredOverload
  func navigationDestination<T:Hashable,V:View>(for type:T.Type,destination:@escaping (T)->V) -> some View {
    Destination<T>(view:self,build:{Group([destination($0)])})
  }
  func navigationDestination<T: Hashable>(
    for type: T.Type, @ViewBuilder destination: @escaping (T) -> Group
  ) -> some View {
    Destination(view: self, build: destination)
  }
  func searchable(text:Binding<String>,placement:SearchFieldPlacement = .automatic,prompt:Text)->SearchableView{
    searchable(text:text,placement:placement,prompt:prompt.value)
  }
  func searchable(text:Binding<String>,placement:SearchFieldPlacement = .automatic,prompt:String="Search",
                  @ViewBuilder suggestions:()->Group)->SearchableView{
    searchable(text:text,placement:placement,prompt:prompt).searchSuggestions(suggestions)
  }
  func searchable(text:Binding<String>,placement:SearchFieldPlacement = .automatic,prompt:Text,
                  @ViewBuilder suggestions:()->Group)->SearchableView{
    searchable(text:text,placement:placement,prompt:prompt.value).searchSuggestions(suggestions)
  }
  func searchable(text:Binding<String>,placement:SearchFieldPlacement = .automatic,prompt:String="Search")->SearchableView{
    SearchableView(view:self,text:text,prompt:prompt)
  }
  func searchCompletion(_ value:String)->some View {
    SearchChoice(content:self,value:value)
  }
}
private var completeSearch:((String)->Void)?
private struct SearchChoice:Primitive {
  let content:any View
  let value:String
  func emit(_ parent:UInt32,_ key:UInt64) {
    guard let completeSearch else{content.emit(parent,key);return}
    Button(action:{completeSearch(value)}) {Group([content])}
      .frame(maxWidth:.infinity,alignment:.leading)
      .padding(10).emit(parent,key)
  }
}
private struct SearchOptions:Primitive {
  let suggestions:Group
  let choose:(String)->Void
  func emit(_ parent:UInt32,_ key:UInt64){
    let old=completeSearch
    completeSearch=choose
    defer{completeSearch=old}
    PocketElement(.effect,"suggestions", ScrollView {VStack(alignment:.leading,spacing:0){suggestions}})
      .emit(parent,key)
  }
}
struct SearchableView:View {
  let view:any View
  let text:Binding<String>
  let prompt:String
  var suggestions=Group([])
  @FocusState private var focused:Bool
  init(view:any View,text:Binding<String>,prompt:String){
    self.view=view
    self.text=text
    self.prompt=prompt
  }
  func searchSuggestions(@ViewBuilder _ content:()->Group)->Self{
    var copy=self
    copy.suggestions=content()
    return copy
  }
  var body:some View {
    VStack(alignment: .leading, spacing: 12) {
      PocketElement(.effect,"search",HStack(spacing:7){
        Image(systemName:"magnifyingglass").foregroundStyle(.secondary)
        TextField(prompt, text: text).submitLabel(.search).focused($focused)
        if !text.wrappedValue.isEmpty{
          Button(action:{text.wrappedValue="";focused=true}){Image(systemName:"xmark.circle.fill")}.accessibilityLabel("Clear search")
        }
      })
      if focused && !suggestions.children.isEmpty {
        SearchOptions(suggestions:suggestions){choice in
          text.wrappedValue=choice
          focused=false
        }
      }
      Group([view]).environment(\.isSearching,focused)
    }
  }
}

private struct NavigationModifier: Primitive,SplitWrapper {
  let content: any View
  let apply: (NavigationBars) -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let route {
      apply(route.bars)
      content.emit(parent, path(key, 1))
    } else {
      let bars = NavigationBars()
      apply(bars)
      PocketElement(.v, "center 8", Group([content, bars])).emit(parent, key)
    }
  }
}

extension View {
  func navigationTitle(_ title: String) -> some View {
    NavigationModifier(content: self) { $0.title = localizedTitle(title) }
  }
  func navigationTitle(_ title:Text) -> some View {navigationTitle(title.value)}
  func navigationBarTitle(_ title:String,displayMode:NavigationBarItem.TitleDisplayMode = .automatic)->some View {
    navigationTitle(title).navigationBarTitleDisplayMode(displayMode)
  }
  func navigationBarTitle(_ title:PocketElement,displayMode:NavigationBarItem.TitleDisplayMode = .automatic)->some View {
    navigationBarTitle(title.value,displayMode:displayMode)
  }
  func navigationBarItems<Leading:View,Trailing:View>(leading:Leading,trailing:Trailing) -> some View {
    toolbar{
      ToolbarItem(placement:.navigationBarLeading){leading}
      ToolbarItem(placement:.navigationBarTrailing){trailing}
    }
  }
  func navigationBarItems<V:View>(leading:V)->some View {
    toolbar{ToolbarItem(placement:.navigationBarLeading){leading}}
  }
  func navigationBarItems<V:View>(trailing:V)->some View {
    toolbar{ToolbarItem(placement:.navigationBarTrailing){trailing}}
  }
  func navigationBarTitleDisplayMode(_ mode: NavigationBarItem.TitleDisplayMode) -> some View {
    NavigationModifier(content: self) { $0.mode = mode }
  }
  func toolbarTitleDisplayMode(_ mode: NavigationBarItem.TitleDisplayMode) -> some View {
    navigationBarTitleDisplayMode(mode)
  }
  func toolbarColorScheme(_ scheme: ColorScheme?, for placements: ToolbarPlacement...) -> some View {
    NavigationModifier(content: self) { bars in
      if placements.isEmpty || placements.contains(.automatic) || placements.contains(.navigationBar) {
        bars.navigationScheme = scheme
      }
      if placements.contains(.bottomBar) { bars.bottomScheme = scheme }
    }
  }
  func toolbarBackground(_ color: Color, for placements: ToolbarPlacement...) -> some View {
    NavigationModifier(content:self) { bars in
      if placements.isEmpty || placements.contains(.automatic) || placements.contains(.navigationBar) { bars.navigationBackground=color }
      if placements.contains(.bottomBar) { bars.bottomBackground=color }
    }
  }
  // Early SwiftUI projects used this argument label before iOS 16 shipped.
  func toolbarBackground(_ color:Color,in placement:ToolbarPlacement)->some View{
    toolbarBackground(color,for:placement)
  }
  func toolbarBackground(_ visibility: Visibility, for placements: ToolbarPlacement...) -> some View {
    NavigationModifier(content:self) { bars in
      if placements.isEmpty || placements.contains(.automatic) || placements.contains(.navigationBar) { bars.navigationVisibility=visibility }
      if placements.contains(.bottomBar) { bars.bottomVisibility=visibility }
    }
  }
  func navigationBarBackButtonHidden(_ hidden: Bool = true) -> some View {
    NavigationModifier(content: self) { $0.hideBack = hidden }
  }
  func navigationBarHidden(_ hidden:Bool)->some View{
    toolbar(hidden ? .hidden:.visible,for:.navigationBar)
  }
  func toolbar(_ visibility:Visibility,for placements:ToolbarPlacement...)->some View{
    NavigationModifier(content:self){bars in
      if placements.isEmpty || placements.contains(.automatic) || placements.contains(.navigationBar) {
        bars.hideNavigationBar=visibility == .hidden
      }
      if placements.contains(.bottomBar) {bars.hideBottomBar=visibility == .hidden}
    }
  }
  func toolbar(@ViewBuilder content: () -> Group) -> some View {
    let items = content()
    return NavigationModifier(content: self) { $0.add(items) }
  }
}
