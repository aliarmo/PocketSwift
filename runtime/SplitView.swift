// Keep row bindings associated with their IDs across edits, insertions and
// deletion. An old control committing on blur must never overwrite a new row.
func ForEach<Row, ID: Hashable>(
  _ data: Binding<[Row]>, id: KeyPath<Row, ID>,
  @ViewBuilder content: (Binding<Row>) -> Group
) -> Group {
  let rows = data.wrappedValue
  var keys: [UInt64] = []
  var children: [any View] = []
  for (offset, row) in rows.enumerated() {
    let identity = row[keyPath: id]
    func position(in current: [Row]) -> Int? {
      if offset < current.count && current[offset][keyPath: id] == identity { return offset }
      return current.firstIndex { $0[keyPath: id] == identity }
    }
    let binding = Binding<Row>(
      get: {
        let current = data.wrappedValue
        return position(in: current).map { current[$0] } ?? row
      },
      set: { value in
        var current = data.wrappedValue
        guard let index = position(in: current) else { return }
        current[index] = value
        data.wrappedValue = current
      })
    children.append(content(binding))
    keys.append(scrollIndex(identity))
  }
  return Group(children, keys: keys)
}
func ForEach<Row: Identifiable>(
  _ data: Binding<[Row]>, @ViewBuilder content: (Binding<Row>) -> Group
) -> Group {
  ForEach(data, id: \.id, content: content)
}

private var selectDetail: (() -> Void)?
private var sidebarEntry: ((AnyHashable,Group) -> (any View)?)?
func selectedListLink(_ value: AnyHashable, _ label: Group) -> (any View)? {
  sidebarEntry?(value,label)
}
private struct SelectionScope<ID: Hashable>: Primitive {
  let selection: Binding<ID?>
  let rows: Group
  func emit(_ parent: UInt32, _ key: UInt64) {
    let previous = sidebarEntry
    sidebarEntry = { item,label in
      guard let id=item.base as? ID else { return nil }
      return SelectionRow(id:id,selection:selection,label:label)
    }
    defer { sidebarEntry=previous }
    rows.emit(parent,key)
  }
}
func List<ID:Hashable>(selection:Binding<ID?>,@ViewBuilder content:()->Group) -> PocketElement {
  PocketElement(.list,"",SelectionScope(selection:selection,rows:content()))
}
private struct MultipleSelection<ID:Hashable>:Primitive {
  let selection:Binding<Set<ID>>
  let rows:Group
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=sidebarEntry
    sidebarEntry={item,label in
      guard let id=item.base as? ID else{return nil}
      return MultipleSelectionRow(id:id,selection:selection,label:label)
    }
    defer{sidebarEntry=previous}
    rows.emit(parent,key)
  }
}
private struct MultipleSelectionRow<ID:Hashable>:Primitive {
  let id:ID
  let selection:Binding<Set<ID>>
  let label:Group
  func emit(_ parent:UInt32,_ key:UInt64){
    let outer=sidebarEntry
    sidebarEntry=nil
    defer{sidebarEntry=outer}
    let selected=selection.wrappedValue.contains(id)
    let link=label.children.count==1 ? label.children.first as? NavigationLink:nil
    let row=Button(action:{
      // Read on dispatch, even if several rows were tapped in one frame.
      var updated=selection.wrappedValue
      if !updated.insert(id).inserted{updated.remove(id)}
      selection.wrappedValue=updated
    }){link?.label ?? label}
    PocketElement(.effect,selected ? "selection selected":"selection normal",row).emit(parent,key)
  }
}
func List<ID:Hashable>(selection:Binding<Set<ID>>,@ViewBuilder content:()->Group)->PocketElement{
  PocketElement(.list,"",MultipleSelection(selection:selection,rows:content()))
}
func List<R:RandomAccessCollection,ID:Hashable>(
  _ data:R,id:KeyPath<R.Element,ID>,selection:Binding<Set<ID>>,
  @ViewBuilder rowContent:(R.Element)->Group
)->PocketElement{
  List{
    ForEach(data,id:id){row in
      MultipleSelectionRow(id:row[keyPath:id],selection:selection,label:rowContent(row))
    }
  }
}
func List<R:RandomAccessCollection>(
  _ data:R,selection:Binding<Set<R.Element.ID>>,
  @ViewBuilder rowContent:(R.Element)->Group
)->PocketElement where R.Element:Identifiable{
  List(data,id:\.id,selection:selection,rowContent:rowContent)
}
enum NavigationSplitViewVisibility { case automatic, all, doubleColumn, detailOnly }
enum NavigationSplitViewStyle {case automatic,balanced,prominentDetail}
private enum SplitStyle:EnvironmentKey{
  static let defaultValue=NavigationSplitViewStyle.automatic
}
extension EnvironmentValues {
  fileprivate var splitStyle:NavigationSplitViewStyle {
    get{self[SplitStyle.self]}
    set{self[SplitStyle.self]=newValue}
  }
}
// Look through transparent wrappers without running a second body pass.
protocol SplitWrapper {var content:any View{get}}
private struct ColumnWidth:Primitive {
  let content:any View
  let lower,ideal,upper:CGFloat?
  func emit(_ parent:UInt32,_ key:UInt64){content.emit(parent,key)}
}
extension View {
  func navigationSplitViewStyle(_ style:NavigationSplitViewStyle)->some View {
    environment(\.splitStyle,style)
  }
  func navigationSplitViewColumnWidth(min:CGFloat?=nil,ideal:CGFloat,max:CGFloat?=nil)->some View{
    ColumnWidth(content:self,lower:min,ideal:ideal,upper:max)
  }
  func navigationSplitViewColumnWidth(_ width:CGFloat)->some View{
    ColumnWidth(content:self,lower:width,ideal:width,upper:width)
  }
}
private func proposedColumn(_ group:Group,default width:CGFloat,limit:CGFloat)->CGFloat {
  var view:any View=group
  for _ in 0..<32 {
    if let wrapper=view as? any SplitWrapper {view=wrapper.content}
    else if let g=view as? Group,g.children.count==1 {view=g.children[0]}
    else if let e=view as? PocketElement,let child=e.children {view=child}
    else {break}
  }
  guard let column=view as? ColumnWidth else{return min(width,limit)}
  let ideal=column.ideal ?? width
  let preferred=max(column.lower ?? 0,min(ideal,column.upper ?? limit))
  return max(0,min(preferred,limit))
}
private struct SplitSidebar: Primitive {
  let sidebar: Group
  let selection: () -> Void
  var back:(()->Void)?=nil
  func emit(_ parent: UInt32, _ key: UInt64) {
    let old = selectDetail
    selectDetail = selection
    defer { selectDetail = old }
    let stack=NavigationStack { sidebar }
    (back.map{stack.returningToSidebar($0)} ?? stack).emit(parent,key)
  }
}
struct NavigationSplitView: View {
  @Environment(\.horizontalSizeClass) private var sizeClass
  @Environment(\.splitStyle) private var style
  @State private var showDetail = false
  @State private var showContent = false
  let sidebar, detail: Group
  let middle:Group?
  let visibility: Binding<NavigationSplitViewVisibility>?
  init(columnVisibility:Binding<NavigationSplitViewVisibility>?=nil,
       @ViewBuilder sidebar: () -> Group, @ViewBuilder detail: () -> Group) {
    self.visibility=columnVisibility
    self.sidebar = sidebar()
    self.detail = detail()
    self.middle=nil
  }
  init(columnVisibility:Binding<NavigationSplitViewVisibility>?=nil,
       @ViewBuilder sidebar:()->Group,@ViewBuilder content:()->Group,@ViewBuilder detail:()->Group) {
    self.visibility=columnVisibility
    self.sidebar=sidebar()
    self.middle=content()
    self.detail=detail()
  }
  private var includesSidebar:Bool {middle==nil || visibility?.wrappedValue != .doubleColumn}
  private var sidebarWidth:CGFloat {
    guard includesSidebar else{return 0}
    let width=viewport.width
    if middle==nil {return proposedColumn(sidebar,default:min(320,max(235,width*0.31)),limit:width*0.55)}
    return proposedColumn(sidebar,default:240,limit:width*0.30)
  }
  private func advance(){
    if middle==nil{showDetail=true}
    else{showContent=true;showDetail=false}
  }
  // Conditional detail builders wrap their one NavigationStack in Groups.
  // Give that stack the back action so pushing a page replaces the button.
  private var detailStack:NavigationStack?{
    var child:any View=detail
    while let group=child as? Group,group.children.count==1{child=group.children[0]}
    return child as? NavigationStack
  }
  var body: some View {
    if visibility?.wrappedValue == .detailOnly {
      detail
    } else if sizeClass == .regular {
      HStack(spacing: 0) {
        if includesSidebar {
          SplitSidebar(sidebar:sidebar,selection:advance).frame(width:sidebarWidth)
          Divider()
        }
        if let middle {
          let room=max(0,viewport.width-sidebarWidth-2)
          let width=proposedColumn(middle,default:320,limit:room*(style == .prominentDetail ? 0.40:0.52))
          SplitSidebar(sidebar:middle,selection:{showDetail=true}).frame(width:width)
          Divider()
        }
        detail.frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    } else if showDetail, let stack=detailStack {
      stack.returningToSidebar { showDetail=false }
    } else if showDetail {
      VStack(alignment: .leading, spacing: 0) {
        Button("Back", systemImage: "chevron.left") { showDetail = false }.padding(.horizontal)
        detail
      }
    } else if let middle,showContent || !includesSidebar {
      SplitSidebar(sidebar:middle,selection:{showDetail=true},back:includesSidebar ? {showContent=false}:nil)
    } else {
      SplitSidebar(sidebar:sidebar,selection:advance)
    }
  }
}

private struct SelectionRow<ID: Hashable>: Primitive {
  let id: ID
  let selection: Binding<ID?>
  let label: Group
  func emit(_ parent: UInt32, _ key: UInt64) {
    // The row consumed the surrounding List selection. A tagged control
    // or link in its label must not recursively select this row again.
    let outer=sidebarEntry
    sidebarEntry=nil
    defer{sidebarEntry=outer}
    let advance = selectDetail
    // A link is the row's action. Nesting it inside another button makes
    // the selection and the pushed destination disagree on compact devices.
    let link = label.children.count == 1 ? label.children.first as? NavigationLink : nil
    let button:any View
    if let link,advance==nil || environmentValues.horizontalSizeClass == .compact && link.destination != nil {
      button=link.selecting { selection.wrappedValue = id }
    } else {
      button=Button(action: {
        selection.wrappedValue = id
        advance?()
      }) { link?.label ?? label }
    }
    PocketElement(
      .effect, selection.wrappedValue == id ? "selection selected" : "selection normal", button
    )
    .emit(parent, key)
  }
}
func List<R: RandomAccessCollection, ID: Hashable>(
  _ data: R, id: KeyPath<R.Element, ID>, selection: Binding<ID?>,
  @ViewBuilder rowContent: (R.Element) -> Group
) -> PocketElement {
  List {
    ForEach(data, id: id) { row in
      SelectionRow(id: row[keyPath: id], selection: selection, label: rowContent(row))
    }
  }
}
func List<R: RandomAccessCollection>(
  _ data: R, selection: Binding<R.Element.ID?>,
  @ViewBuilder rowContent: (R.Element) -> Group
) -> PocketElement where R.Element: Identifiable {
  List(data, id: \.id, selection: selection, rowContent: rowContent)
}
func List<R: RandomAccessCollection>(
  _ data: R, selection: Binding<R.Element.ID>,
  @ViewBuilder rowContent: (R.Element) -> Group
) -> PocketElement where R.Element: Identifiable {
  List(
    data, id: \.id,
    selection: Binding(
      get: { selection.wrappedValue }, set: { if let value = $0 { selection.wrappedValue = value } }
    ), rowContent: rowContent)
}
