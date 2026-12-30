// A closed branch never constructs its descendants. Use identified children
// at each depth so expanding a sibling doesn't reset its neighbors.
private struct OutlineRows<Data:RandomAccessCollection,ID:Hashable>:Primitive {
  let data:Data
  let id:KeyPath<Data.Element,ID>
  let children:KeyPath<Data.Element,Data?>
  let row:(Data.Element)->Group
  let depth:Int
  func emit(_ parent:UInt32,_ key:UInt64){
    ForEach(data,id:id){item in
      if depth<64,let nested=item[keyPath:children] {
        DisclosureGroup {
          OutlineRows(data:nested,id:id,children:children,row:row,depth:depth+1).padding(.leading,16)
        } label:{row(item)}
      }else{row(item)}
    }.emit(parent,key)
  }
}
func OutlineGroup<Data:RandomAccessCollection,ID:Hashable>(
  _ data:Data,id:KeyPath<Data.Element,ID>,children:KeyPath<Data.Element,Data?>,
  @ViewBuilder content:@escaping(Data.Element)->Group
)->some View{
  OutlineRows(data:data,id:id,children:children,row:content,depth:0)
}
func OutlineGroup<Data:RandomAccessCollection>(
  _ data:Data,children:KeyPath<Data.Element,Data?>,@ViewBuilder content:@escaping(Data.Element)->Group
)->some View where Data.Element:Identifiable{
  OutlineGroup(data,id:\.id,children:children,content:content)
}

func OutlineGroup<Node:Identifiable>(_ root:Node,children:KeyPath<Node,[Node]?>,
  @ViewBuilder content:@escaping(Node)->Group)->some View{
  OutlineRows(data:[root],id:\.id,children:children,row:content,depth:0)
}
struct ReorderDifference<ID:Hashable,CollectionID:Hashable> {
  enum Position {case before(ID),end}
  struct Destination {let position:Position}
  let sources:[ID]
  let destination:Destination
}
private typealias ReorderAction=(AnyHashable,AnyHashable?)->Void
private var reorderAction:ReorderAction?
private struct ReorderScope:Primitive {
  let content:any View
  let action:ReorderAction
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=reorderAction
    reorderAction=action
    defer{reorderAction=previous}
    content.emit(parent,key)
  }
}
private struct ReorderableRows:Primitive {
  let rows:Group
  func emit(_ parent:UInt32,_ key:UInt64){
    guard let action=reorderAction,let identity=rows.scrollValue else{rows.emit(parent,key);return}
    let count=rows.children.count
    EditableRows(rows:rows,remove:nil,move:{from,to in
      guard (0..<count).contains(from),(0...count).contains(to) else{return}
      action(identity(from),to==count ? nil:identity(to))
    },alwaysEditing:true).emit(parent,key)
  }
}
extension Group {
  func reorderable()->some View{ReorderableRows(rows:self)}
}
extension View {
  func reorderContainer<Item:Identifiable>(for type:Item.Type,
    _ apply:@escaping (ReorderDifference<Item.ID,Never>)->Void)->some View{
    ReorderScope(content:self){source,before in
      guard let id=source.base as? Item.ID else{return}
      if let before {
        guard let target=before.base as? Item.ID else{return}
        apply(.init(sources:[id],destination:.init(position:.before(target))))
      }else{
        apply(.init(sources:[id],destination:.init(position:.end)))
      }
    }
  }
}
