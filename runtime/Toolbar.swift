enum NavigationBarItem {
  enum TitleDisplayMode { case automatic, inline, large, inlineLarge }
}
enum ToolbarPlacement { case automatic, navigationBar, bottomBar, tabBar }
enum ToolbarMinimizationBehavior:String {case automatic,never,onScrollDown,onScrollUp}
struct ToolbarItemVisibilityPriority:Comparable {
  let rank:Int
  private init(_ rank:Int){self.rank=rank}
  init(higherThan other:Self){rank=other.rank+1}
  init(lowerThan other:Self){rank=other.rank-1}
  static let high=Self(100),low=Self(-100),automatic=Self(0)
  static func < (lhs:Self,rhs:Self)->Bool{lhs.rank<rhs.rank}
}
enum ToolbarItemPlacement {
  case automatic, principal, navigation, primaryAction, secondaryAction
  case topBarPinnedTrailing,topBarPinnedLeading
  case topBarLeading, topBarTrailing, navigationBarLeading, navigationBarTrailing
  case bottomBar, status, cancellationAction, confirmationAction, destructiveAction, keyboard
}
protocol ToolbarContent: View {}
extension Group: ToolbarContent {}
typealias ToolbarContentBuilder = ViewBuilder
struct ToolbarItem: Primitive, ToolbarContent {
  let placement: ToolbarItemPlacement
  let content: Group
  private var shared: Visibility = .automatic
  private var identity:UInt64?
  private(set) var priority:ToolbarItemVisibilityPriority?
  init(id:String?=nil,placement: ToolbarItemPlacement = .automatic, @ViewBuilder content: () -> Group) {
    identity=id.map{stableHash($0)}
    self.placement = placement
    self.content = content()
  }
  func visibilityPriority(_ priority:ToolbarItemVisibilityPriority)->Self{
    var copy=self
    copy.priority=priority
    return copy
  }
  func sharedBackgroundVisibility(_ visibility: Visibility) -> Self {
    var copy = self
    copy.shared = visibility
    return copy
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let key=identity.map{path(key,$0)} ?? key
    if shared == .hidden {
      PocketElement(.effect, "bare", content).emit(parent,key)
    } else { content.emit(parent, key) }
  }
}
typealias ToolbarItemGroup = ToolbarItem
struct ToolbarOverflowMenu:ToolbarContent {
  let items:Group
  init(@ViewBuilder content:()->Group){items=content()}
  var body:some View{Menu{items} label:{Image(systemName:"ellipsis").accessibilityLabel("More")}}
}
extension View {
  func toolbarOverflowMenu(@ViewBuilder content:()->Group)->some View{
    toolbar{ToolbarOverflowMenu(content:content)}
  }
  func toolbarMinimizationBehavior(_ behavior:ToolbarMinimizationBehavior,for placement:ToolbarPlacement)->PocketElement{
    let bar=placement == .bottomBar ? "bottom":placement == .tabBar ? "tab":"top"
    return PocketElement(.effect,"minimizeToolbar \(behavior.rawValue) \(bar)",self)
  }
}

// Collected separately for each depth. Never take title or button state
// from another page, including a retained page beneath the current one.
final class NavigationBars: Primitive {
  var hideNavigationBar=false
  var hideBottomBar=false
  var navigationScheme: ColorScheme?
  var bottomScheme: ColorScheme?
  var navigationBackground: Color?
  var bottomBackground: Color?
  var navigationVisibility: Visibility = .automatic
  var bottomVisibility: Visibility = .automatic
  private func style(_ bar: String, _ scheme: ColorScheme?) -> String {
    let appearance=UINavigationBar.appearance()
    let settings=bar=="title" ? appearance.scrollEdgeAppearance ?? appearance.standardAppearance:appearance.standardAppearance
    let background = bar == "bottom" ? bottomBackground : navigationBackground ?? settings.backgroundColor.map{Color($0)}
    let visibility = bar == "bottom" ? bottomVisibility : navigationVisibility
    let style = bar + (scheme.map { $0 == .dark ? " dark" : " light" } ?? "")
    guard let background, visibility != .hidden else { return style }
    return style + (scheme == nil ? "  " : " ") + background.rawValue + (background.patternName.map{"\0"+$0} ?? "")
  }
  var title = ""
  var mode: NavigationBarItem.TitleDisplayMode = .automatic
  var hideBack = false
  var back: PocketElement?
  private var leading: [any View] = []
  private var principal: [any View] = []
  private var trailing: [any View] = []
  private var overflow:[any View]=[]
  private var bottom: [any View] = []
  private var keyboard: [any View] = []

  func add(_ group: Group) {
    func empty(_ content: Group) -> Bool {
      content.children.allSatisfy { ($0 as? Group).map(empty) ?? false }
    }
    for view in group.children {
      if let nested = view as? Group {
        add(nested)
      } else if let more=view as? ToolbarOverflowMenu {
        overflow.append(more.items)
      } else if let item = view as? ToolbarItem {
        if empty(item.content) { continue }
        switch item.placement {
        case .navigation, .topBarLeading, .navigationBarLeading, .cancellationAction,.topBarPinnedLeading:
          leading.append(item)
        case .principal:
          principal.append(item)
        case .bottomBar, .status:
          bottom.append(item)
        case .keyboard:
          keyboard.append(item)
        case .secondaryAction:
          if viewport.width<600 && (item.priority?.rank ?? 0)<=0 {overflow.append(item)}
          else{trailing.append(item)}
        case .confirmationAction:
          trailing.append(item.bold())
        case .destructiveAction:
          trailing.append(item.tint(.red))
        default:
          trailing.append(item)
        }
      } else {
        trailing.append(view)
      }
    }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let inline = mode == .inline || mode == .inlineLarge || (mode == .automatic && back != nil)
    // Reserve one slot for overflow. Remove the lowest priorities first,
    // retaining declaration order and all actions in both presentations.
    if trailing.contains(where:{($0 as? ToolbarItem)?.priority != nil}){
      let capacity=max(2,Int(viewport.width/100)+(inline ? 0:1))
      if trailing.count+(overflow.isEmpty ? 0:1)>capacity{
        let rank:(Int)->Int={i in
          guard let item=self.trailing[i] as? ToolbarItem else{return 0}
          if item.placement == .topBarPinnedTrailing{return Int.max}
          return item.priority?.rank ?? 0
        }
        let kept=Set(trailing.indices.sorted{rank($0)>rank($1)}.prefix(capacity-1))
        overflow.insert(contentsOf:trailing.indices.filter{!kept.contains($0)}.map{trailing[$0]},at:0)
        trailing=trailing.indices.filter{kept.contains($0)}.map{trailing[$0]}
      }
    }
    if !overflow.isEmpty{trailing.append(ToolbarOverflowMenu{Group(overflow)})}
    if let back, !hideBack { leading.insert(back, at: 0) }
    if inline && !title.isEmpty && principal.isEmpty {
      if mode == .inlineLarge {
        leading.append(UINavigationBar.appearance().titleInk(Text(title).font(.title).bold().lineLimit(1),large:true))
      } else {
        principal.append(UINavigationBar.appearance().titleInk(Text(title).font(UINavigationBar.appearance().titleFont(false)).lineLimit(1),large:false))
      }
    }
    if !hideNavigationBar && (!leading.isEmpty || !trailing.isEmpty || !principal.isEmpty) {
      let groups = [leading, principal, trailing].map { PocketElement(.h, "12 center", Group($0)) }
      PocketElement(.toolbar, style("top",navigationScheme), Group(groups)).emit(parent, path(key, 0))
    }
    if !hideNavigationBar && !inline && !title.isEmpty {
      let heading = Text(title).font(UINavigationBar.appearance().titleFont(true))
        .minimumScaleFactor(0.76).lineLimit(1)
      PocketElement(.toolbar, style("title",navigationScheme), UINavigationBar.appearance().titleInk(heading,large:true)).emit(parent, path(key, 1))
    }
    if !hideBottomBar && !bottom.isEmpty {
      PocketElement(.toolbar, style("bottom",bottomScheme), Group(bottom)).emit(parent, path(key, 2))
    }
    if !keyboard.isEmpty {
      PocketElement(.toolbar, "keyboard", Group(keyboard)).emit(parent, path(key, 3))
    }
  }
}
