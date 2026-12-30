#sourceLocation(file:"PocketSwift+CollectionView.swift",line:1)
// A local list layout. Identifiers, registration closures and hosted SwiftUI
// views stay in Swift. The browser receives ordinary, keyed scene nodes.
extension IndexPath {
  init(item:Int,section:Int){self.init(indexes:[section,item])}
  init(row:Int,section:Int){self.init(item:row,section:section)}
  var section:Int{isEmpty ? 0:self[0]}
  var item:Int{count<2 ? 0:self[1]}
  var row:Int{item}
}

struct NSDiffableDataSourceSnapshot<Section:Hashable,Item:Hashable> {
  private(set) var sectionIdentifiers=[Section]()
  fileprivate var rows=[Section:[Item]]()
  fileprivate var reload=Set<Item>()
  private var membership=Set<Item>()
  var itemIdentifiers:[Item]{sectionIdentifiers.flatMap{rows[$0] ?? []}}
  var numberOfSections:Int{sectionIdentifiers.count}
  var numberOfItems:Int{membership.count}
  mutating func appendSections(_ ids:[Section]){
    for id in ids where rows[id]==nil {sectionIdentifiers.append(id);rows[id]=[]}
  }
  mutating func appendItems(_ ids:[Item],toSection section:Section?=nil){
    guard let section=section ?? sectionIdentifiers.last,rows[section] != nil else{return}
    for id in ids where membership.insert(id).inserted {rows[section,default:[]].append(id)}
  }
  mutating func deleteItems(_ ids:[Item]){
    let discarded=Set(ids)
    membership.subtract(discarded)
    for key in sectionIdentifiers{rows[key]?.removeAll{discarded.contains($0)}}
  }
  mutating func deleteSections(_ ids:[Section]){
    let removed=Set(ids)
    for id in ids{membership.subtract(rows.removeValue(forKey:id) ?? [])}
    sectionIdentifiers.removeAll{removed.contains($0)}
  }
  mutating func deleteAllItems(){self=Self()}
  mutating func reloadItems(_ ids:[Item]){reload.formUnion(ids)}
  mutating func reconfigureItems(_ ids:[Item]){reloadItems(ids)}
  func itemIdentifiers(inSection id:Section)->[Item]{rows[id] ?? []}
  func numberOfItems(inSection id:Section)->Int{rows[id]?.count ?? 0}
  func indexOfSection(_ id:Section)->Int?{sectionIdentifiers.firstIndex(of:id)}
  func indexOfItem(_ id:Item)->Int?{itemIdentifiers.firstIndex(of:id)}
  func sectionIdentifier(containingItem id:Item)->Section?{sectionIdentifiers.first{rows[$0]?.contains(id)==true}}
  fileprivate func item(at index:IndexPath)->Item?{
    guard sectionIdentifiers.indices.contains(index.section),
      let items=rows[sectionIdentifiers[index.section]],items.indices.contains(index.item) else{return nil}
    return items[index.item]
  }
}

struct NSDirectionalEdgeInsets {
  var top:CGFloat=0,leading:CGFloat=0,bottom:CGFloat=0,trailing:CGFloat=0
  static let zero=Self()
  fileprivate var edges:EdgeInsets{EdgeInsets(top:top,leading:leading,bottom:bottom,trailing:trailing)}
}
enum NSCollectionLayoutDimension {
  case fractionalWidth(CGFloat),fractionalHeight(CGFloat),estimated(CGFloat),absolute(CGFloat)
}
struct NSCollectionLayoutSize {
  let widthDimension:NSCollectionLayoutDimension
  let heightDimension:NSCollectionLayoutDimension
}
final class NSCollectionLayoutBoundarySupplementaryItem {
  let layoutSize:NSCollectionLayoutSize
  let elementKind:String
  let alignment:VerticalAlignment
  var contentInsets=NSDirectionalEdgeInsets.zero
  init(layoutSize:NSCollectionLayoutSize,elementKind:String,alignment:VerticalAlignment){
    self.layoutSize=layoutSize
    self.elementKind=elementKind
    self.alignment=alignment
  }
}
struct UICollectionLayoutListConfiguration {
  enum Appearance {case plain,grouped,insetGrouped,sidebar,sidebarPlain}
  let appearance:Appearance
  var backgroundColor:UIColor?
  var showsSeparators=true
  init(appearance:Appearance){self.appearance=appearance}
}
struct NSCollectionLayoutEnvironment {
  struct Container {
    let contentSize:CGSize
    var effectiveContentSize:CGSize{contentSize}
  }
  let container:Container
}
final class NSCollectionLayoutSection {
  var contentInsets=NSDirectionalEdgeInsets.zero
  var boundarySupplementaryItems=[NSCollectionLayoutBoundarySupplementaryItem]()
  var configuration:UICollectionLayoutListConfiguration?
  static func list(using config:UICollectionLayoutListConfiguration,layoutEnvironment:NSCollectionLayoutEnvironment)->NSCollectionLayoutSection{
    let layout=NSCollectionLayoutSection()
    layout.configuration=config
    if config.appearance == .insetGrouped{
      layout.contentInsets.leading=16;layout.contentInsets.trailing=16;layout.contentInsets.bottom=12
    }
    return layout
  }
}
struct UICollectionViewLayoutAttributes {let frame:CGRect}
class UICollectionViewLayout {
  fileprivate var frames=[IndexPath:CGRect]()
  func layoutAttributesForItem(at indexPath:IndexPath)->UICollectionViewLayoutAttributes?{
    frames[indexPath].map{UICollectionViewLayoutAttributes(frame:$0)}
  }
  fileprivate func section(_ index:Int,_ size:CGSize)->NSCollectionLayoutSection{NSCollectionLayoutSection()}
}
class UICollectionViewCompositionalLayout:UICollectionViewLayout {
  typealias Provider=(Int,NSCollectionLayoutEnvironment)->NSCollectionLayoutSection?
  private let provider:Provider
  init(sectionProvider:@escaping Provider){provider=sectionProvider;super.init()}
  static func list(using config:UICollectionLayoutListConfiguration)->UICollectionViewCompositionalLayout {
    UICollectionViewCompositionalLayout{_,environment in .list(using:config,layoutEnvironment:environment)}
  }
  fileprivate override func section(_ index:Int,_ size:CGSize)->NSCollectionLayoutSection{
    provider(index,NSCollectionLayoutEnvironment(container:.init(contentSize:size))) ?? NSCollectionLayoutSection()
  }
}

struct UIHostingConfiguration {
  fileprivate let content:Group
  private var insets=EdgeInsets(top:6,leading:16,bottom:6,trailing:16)
  private var background:Color?
  init(@ViewBuilder content:()->Group){self.content=content()}
  func margins(_ edges:Edge.Set,_ size:CGFloat)->Self{
    var copy=self
    if edges.contains(.top){copy.insets.top=size}
    if edges.contains(.leading){copy.insets.leading=size}
    if edges.contains(.bottom){copy.insets.bottom=size}
    if edges.contains(.trailing){copy.insets.trailing=size}
    return copy
  }
  func background(_ color:Color)->Self{var copy=self;copy.background=color;return copy}
  fileprivate var body:PocketElement {
    let row=content.frame(maxWidth:.infinity,alignment:.leading).padding(insets)
    if let background{return row.background(background)}
    return row
  }
}
class UICollectionReusableView:UIView {
  var contentConfiguration:UIHostingConfiguration?
  required override init(frame:CGRect = .zero){super.init(frame:frame)}
  fileprivate func hostedView()->PocketElement{
    contentConfiguration?.body ?? preview()
  }
  func prepareForReuse(){contentConfiguration=nil}
}
class UICollectionViewCell:UICollectionReusableView {}
struct UICollectionViewUpdateItem {}
final class UIDragItem {
  var localObject:Any?
  let itemProvider:NSItemProvider
  init(itemProvider:NSItemProvider){self.itemProvider=itemProvider}
}
struct UIDragSession {}
struct UIDropSession {let items:[UIDragItem]}
struct UICollectionViewDropProposal {
  enum Operation {case move,forbidden,cancel,copy}
  enum Intent {case unspecified,insertAtDestinationIndexPath,insertIntoDestinationIndexPath}
  let operation:Operation
  var intent:Intent = .unspecified
}
struct UICollectionViewDropCoordinator {let destinationIndexPath:IndexPath?}
protocol UICollectionViewDragDelegate:AnyObject {
  func collectionView(_ collectionView:UICollectionView,itemsForBeginning session:UIDragSession,at indexPath:IndexPath)->[UIDragItem]
}
protocol UICollectionViewDropDelegate:AnyObject {
  func collectionView(_ collectionView:UICollectionView,dropSessionDidUpdate session:UIDropSession,withDestinationIndexPath destinationIndexPath:IndexPath?)->UICollectionViewDropProposal
  func collectionView(_ collectionView:UICollectionView,performDropWith coordinator:UICollectionViewDropCoordinator)
}
protocol UICollectionViewDelegate:UIScrollViewDelegate {
  func collectionView(_ collectionView:UICollectionView,didSelectItemAt indexPath:IndexPath)
}
extension UICollectionViewDelegate {
  func collectionView(_ collectionView:UICollectionView,didSelectItemAt indexPath:IndexPath){}
}
protocol UICollectionViewDataSource:AnyObject {
  func contents(for collection:UICollectionView)->Group
}
class UICollectionView:UIScrollView {
  struct CellRegistration<Cell:UICollectionViewCell,Item>{
    fileprivate let configure:(Cell,IndexPath,Item)->Void
    init(handler:@escaping (Cell,IndexPath,Item)->Void){configure=handler}
  }
  struct SupplementaryRegistration<Cell:UICollectionReusableView>{
    fileprivate let kind:String
    fileprivate let configure:(Cell,String,IndexPath)->Void
    init(elementKind:String,handler:@escaping(Cell,String,IndexPath)->Void){
      kind=elementKind;configure=handler
    }
  }
  enum ScrollPosition:String {case top,bottom,centeredVertically,left,right,centeredHorizontally}
  static let elementKindSectionHeader="UICollectionElementKindSectionHeader"
  static let elementKindSectionFooter="UICollectionElementKindSectionFooter"
  let collectionViewLayout:UICollectionViewLayout
  weak var dataSource:(any UICollectionViewDataSource)?
  weak var dragDelegate:(any UICollectionViewDragDelegate)?
  weak var dropDelegate:(any UICollectionViewDropDelegate)?
  var allowsSelection=true,allowsFocus=true,dragInteractionEnabled=false
  fileprivate var paths=[ObjectIdentifier:IndexPath]()
  fileprivate var cells=[IndexPath:UICollectionViewCell]()
  var indexPathsForVisibleItems:[IndexPath]{
    cells.keys.filter{path in
      guard let rect=collectionViewLayout.frames[path] else{return false}
      return rect.maxY>=contentOffset.y && rect.minY<=contentOffset.y+bounds.height
    }.sorted()
  }
  init(frame:CGRect,collectionViewLayout:UICollectionViewLayout){
    self.collectionViewLayout=collectionViewLayout
    super.init(frame:frame)
  }
  func indexPath(for cell:UICollectionViewCell)->IndexPath?{paths[ObjectIdentifier(cell)]}
  func cellForItem(at index:IndexPath)->UICollectionViewCell?{cells[index]}
  func scrollToItem(at index:IndexPath,at position:ScrollPosition,animated:Bool){
    request("item \(index.section) \(index.item) \(position.rawValue)",animated)
  }
  func dequeueConfiguredReusableCell<Cell,Item>(using registration:CellRegistration<Cell,Item>,
    for index:IndexPath,item:Item?)->Cell{
    let cell=Cell(frame:.zero)
    paths[ObjectIdentifier(cell)]=index
    if let value=item ?? (NSNull() as? Item){registration.configure(cell,index,value)}
    return cell
  }
  func dequeueConfiguredReusableSupplementary<Cell>(using registration:SupplementaryRegistration<Cell>,for index:IndexPath)->Cell{
    let cell=Cell(frame:.zero)
    registration.configure(cell,registration.kind,index)
    return cell
  }
  override func content()->PocketElement?{
    let rows=dataSource?.contents(for:self) ?? Group([])
    let padding=EdgeInsets(top:contentInset.top,leading:contentInset.left,bottom:contentInset.bottom,trailing:contentInset.right)
    let list=ScrollView{
      VStack(alignment:.leading,spacing:0){rows}.frame(maxWidth:.infinity,alignment:.leading).padding(padding)
    }
    return PocketElement(.effect,"collectionView "+command,list){[weak self] event in self?.scrolled(event)}
  }
}

struct NSDiffableDataSourceSectionSnapshot<Item:Hashable> {let items:[Item]}
struct NSDiffableDataSourceSectionTransaction<Section:Hashable,Item:Hashable> {
  let sectionIdentifier:Section
  let initialSnapshot:NSDiffableDataSourceSectionSnapshot<Item>
  let finalSnapshot:NSDiffableDataSourceSectionSnapshot<Item>
}
struct NSDiffableDataSourceTransaction<Section:Hashable,Item:Hashable>{
  let initialSnapshot:NSDiffableDataSourceSnapshot<Section,Item>
  let finalSnapshot:NSDiffableDataSourceSnapshot<Section,Item>
  let sectionTransactions:[NSDiffableDataSourceSectionTransaction<Section,Item>]
}
private struct PocketSupplement<Section:Hashable>:Hashable {
  let section:Section
  let kind:String
}
class UICollectionViewDiffableDataSource<Section:Hashable,Item:Hashable>:UICollectionViewDataSource {
  typealias Snapshot=NSDiffableDataSourceSnapshot<Section,Item>
  typealias CellProvider=(UICollectionView,IndexPath,Item)->UICollectionViewCell?
  typealias SupplementaryViewProvider=(UICollectionView,String,IndexPath)->UICollectionReusableView?
  struct ReorderingHandlers {
    var canReorderItem:((Item)->Bool)?
    var didReorder:((NSDiffableDataSourceTransaction<Section,Item>)->Void)?
  }
  var reorderingHandlers=ReorderingHandlers()
  var supplementaryViewProvider:SupplementaryViewProvider?
  private weak var collection:UICollectionView?
  private let provider:CellProvider
  private var model=Snapshot()
  private var retained=[Item:UICollectionViewCell]()
  private var supplementary=[PocketSupplement<Section>:UICollectionReusableView]()
  private var locations=[Item:IndexPath]()
  init(collectionView:UICollectionView,cellProvider:@escaping CellProvider){
    collection=collectionView
    provider=cellProvider
    collectionView.dataSource=self
  }
  func itemIdentifier(for index:IndexPath)->Item?{model.item(at:index)}
  func indexPath(for item:Item)->IndexPath?{locations[item]}
  func snapshot()->Snapshot{model}
  func apply(_ snapshot:Snapshot,animatingDifferences:Bool=true,completion:(()->Void)?=nil){
    defer{completion?()}
    guard !snapshot.reload.isEmpty || model.sectionIdentifiers != snapshot.sectionIdentifiers || model.rows != snapshot.rows else{return}
    locations.removeAll(keepingCapacity:true)
    for (s,section) in snapshot.sectionIdentifiers.enumerated(){
      for (i,id) in snapshot.itemIdentifiers(inSection:section).enumerated(){locations[id]=IndexPath(item:i,section:s)}
    }
    for id in retained.keys where locations[id]==nil || snapshot.reload.contains(id){
      retained.removeValue(forKey:id)?.prepareForReuse()
    }
    // Section registrations may depend on the first row or section index.
    for key in supplementary.keys where snapshot.rows[key.section]==nil ||
        model.rows[key.section]?.first != snapshot.rows[key.section]?.first ||
        model.indexOfSection(key.section) != snapshot.indexOfSection(key.section){
      supplementary.removeValue(forKey:key)?.prepareForReuse()
    }
    model=snapshot
    model.reload.removeAll(keepingCapacity:false)
  }
  private func move(_ item:Item,section:Section,from source:Int,to destination:Int){
    guard let view=collection,let index=model.indexOfSection(section),
          let rows=model.rows[section],rows.indices.contains(source),rows[source]==item,
          (0...rows.count).contains(destination),reorderingHandlers.canReorderItem?(item)==true else{return}
    let end=destination>source ? destination-1:destination
    guard end != source else{return}
    let startPath=IndexPath(item:source,section:index)
    let endPath=IndexPath(item:end,section:index)
    let dragging=view.dragDelegate?.collectionView(view,itemsForBeginning:UIDragSession(),at:startPath)
    guard dragging?.isEmpty != true else{return}
    if let delegate=view.dropDelegate {
      let proposal=delegate.collectionView(view,dropSessionDidUpdate:UIDropSession(items:dragging ?? []),withDestinationIndexPath:endPath)
      guard proposal.operation == .move else{return}
      delegate.collectionView(view,performDropWith: UICollectionViewDropCoordinator(destinationIndexPath:endPath))
    }
    let before=model
    var after=before,items=rows
    items.remove(at:source)
    items.insert(item,at:end)
    after.rows[section]=items
    apply(after)
    let change=NSDiffableDataSourceSectionTransaction(sectionIdentifier:section,
      initialSnapshot:.init(items:rows),finalSnapshot:.init(items:items))
    reorderingHandlers.didReorder?(.init(initialSnapshot:before,finalSnapshot:after,sectionTransactions:[change]))
  }
  func contents(for collection:UICollectionView)->Group{
    collection.paths.removeAll(keepingCapacity:true)
    collection.cells.removeAll(keepingCapacity:true)
    let layout=collection.collectionViewLayout
    let size=collection.bounds.size == .zero ? UIScreen.main.bounds.size:collection.bounds.size
    var groups=[any View](),keys=[UInt64]()
    for (sectionIndex,section) in model.sectionIdentifiers.enumerated(){
      let descriptor=layout.section(sectionIndex,size)
      let header=IndexPath(item:0,section:sectionIndex)
      let sectionKey=stableHash(section)
      var children=[any View](),ids=[UInt64]()
      func append(_ item:NSCollectionLayoutBoundarySupplementaryItem){
        let key=PocketSupplement(section:section,kind:item.elementKind)
        guard let cell=supplementary[key] ?? supplementaryViewProvider?(collection,item.elementKind,header) else{return}
        supplementary[key]=cell
        var view=cell.hostedView().padding(item.contentInsets.edges)
        if case let .absolute(height)=item.layoutSize.heightDimension{view=view.frame(height:height)}
        children.append(view)
        ids.append(stableHash(key))
      }
      for item in descriptor.boundarySupplementaryItems where item.alignment == .top{append(item)}
      let items=model.itemIdentifiers(inSection:section)
      let movable=collection.dragInteractionEnabled ? items.indices.filter{reorderingHandlers.canReorderItem?(items[$0])==true}:[]
      var ordinal=0
      for (i,id) in items.enumerated(){
        let index=IndexPath(item:i,section:sectionIndex)
        guard let cell=retained[id] ?? provider(collection,index,id) else{continue}
        retained[id]=cell
        collection.paths[ObjectIdentifier(cell)]=index
        collection.cells[index]=cell
        var hosted=cell.hostedView()
        if collection.allowsSelection,let delegate=collection.delegate as? any UICollectionViewDelegate {
          hosted=hosted.onTapGesture{[weak collection,weak delegate] in
            if let collection{delegate?.collectionView(collection,didSelectItemAt:index)}
          }
        }
        let row=PocketElement(.effect,"collectionRow \(sectionIndex) \(i)",hosted){[weak layout,weak collection] event in
          if event.phase==6 {
            layout?.frames[index]=CGRect(x:0,y:event.x,width:collection?.bounds.width ?? 0,height:event.y)
          }
        }
        if movable.count>1,ordinal<movable.count,movable[ordinal]==i{
          let mark=ordinal
          let handle=PocketElement(.effect,"moveHandle \(sectionKey) \(mark) \(movable.count)"){[weak self] event in
            guard let target=Int(exactly:event.x),(0...movable.count).contains(target) else{return}
            let position=target==movable.count ? movable[movable.count-1]+1:movable[target]
            self?.move(id,section:section,from:i,to:position)
          }
          children.append(HStack(spacing:4){row;handle})
          ordinal+=1
        }else{children.append(row)}
        ids.append(stableHash(id))
      }
      for item in descriptor.boundarySupplementaryItems where item.alignment != .top{append(item)}
      let content=Group(children,keys:ids,scrollIDs:false)
      let group=VStack(alignment:.leading,spacing:0){content}.padding(descriptor.contentInsets.edges)
      groups.append(group)
      keys.append(sectionKey)
    }
    return Group(groups,keys:keys,scrollIDs:false)
  }
}
