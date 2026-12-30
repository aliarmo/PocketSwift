#sourceLocation(file:"PocketSwift+FetchedResults.swift",line:1)
// Reuse the managed context's sort, predicate and identity semantics. The
// delegate is notified only about changes to this fetch, never the whole DB.
struct NSFetchedResultsSectionInfo {
  let name:String
  var objects:[Any]?
  var numberOfObjects:Int{objects?.count ?? 0}
}
final class NSDiffableDataSourceSnapshotReference {
  let sectionIdentifiers:[String]
  private let groups:[String:[NSManagedObjectID]]
  var itemIdentifiers:[NSManagedObjectID]{sectionIdentifiers.flatMap{groups[$0] ?? []}}
  var numberOfSections:Int{sectionIdentifiers.count}
  var numberOfItems:Int{groups.values.reduce(0){$0+$1.count}}
  fileprivate init(_ sections:[NSFetchedResultsSectionInfo]){
    sectionIdentifiers=sections.map(\.name)
    groups=Dictionary(uniqueKeysWithValues:sections.map{section in
      (section.name,(section.objects ?? []).compactMap{($0 as? NSManagedObject)?.objectID})
    })
  }
  func itemIdentifiers(inSectionWithIdentifier name:String)->[NSManagedObjectID]{groups[name] ?? []}
}
protocol NSFetchedResultsControllerDelegate:AnyObject {
  func controller(_ controller:NSFetchedResultsController<NSFetchRequestResult>,didChangeContentWith snapshot:NSDiffableDataSourceSnapshotReference)
  func controllerDidChangeContent(_ controller:NSFetchedResultsController<NSFetchRequestResult>)
}
extension NSFetchedResultsControllerDelegate {
  func controller(_ controller:NSFetchedResultsController<NSFetchRequestResult>,didChangeContentWith snapshot:NSDiffableDataSourceSnapshotReference){}
  func controllerDidChangeContent(_ controller:NSFetchedResultsController<NSFetchRequestResult>){}
}
final class NSFetchedResultsController<Result> {
  let fetchRequest:NSFetchRequest<Result>
  let managedObjectContext:NSManagedObjectContext
  weak var delegate:(any NSFetchedResultsControllerDelegate)?
  private(set) var fetchedObjects:[Result]?
  private(set) var sections:[NSFetchedResultsSectionInfo]?
  private var group:(Result)->String
  private var observation:SwiftUI.AnyCancellable?
  private var previous:NSDiffableDataSourceSnapshotReference?
  private var erased:NSFetchedResultsController<NSFetchRequestResult>?
  private var fetching=false
  init(fetchRequest:NSFetchRequest<Result>,managedObjectContext:NSManagedObjectContext,
       sectionNameKeyPath:String?,cacheName:String?){
    self.fetchRequest=fetchRequest
    self.managedObjectContext=managedObjectContext
    group={row in
      guard let key=sectionNameKeyPath,let value=(row as? NSManagedObject)?.value(forKeyPath:key) else{return ""}
      return String(describing:value)
    }
  }
  convenience init<Value>(fetchRequest:NSFetchRequest<Result>,managedObjectContext:NSManagedObjectContext,
                          sectionNameKeyPath path:KeyPath<Result,Value>,cacheName:String?){
    self.init(fetchRequest:fetchRequest,managedObjectContext:managedObjectContext,sectionNameKeyPath:nil,cacheName:cacheName)
    group={row in
      guard let value=pocketScalar(row[keyPath:path]) else{return ""}
      return String(describing:value)
    }
  }
  func object(at indexPath:IndexPath)->Result{
    sections![indexPath[0]].objects![indexPath[1]] as! Result
  }
  func performFetch()throws{
    guard !fetching else{return}
    fetching=true
    defer{fetching=false}
    if observation==nil {
      observation=NotificationCenter.default.publisher(for:.NSManagedObjectContextObjectsDidChange,object:managedObjectContext)
        .sink{[weak self] _ in try? self?.performFetch()}
    }
    let rows=try managedObjectContext.fetch(fetchRequest)
    var indices=[String:Int](),groups=[NSFetchedResultsSectionInfo]()
    for row in rows {
      let name=group(row)
      let index=indices[name] ?? groups.count
      if index==groups.count {
        groups.append(NSFetchedResultsSectionInfo(name:name,objects:[]))
        indices[name]=index
      }
      groups[index].objects?.append(row)
    }
    fetchedObjects=rows
    sections=groups
    guard let delegate else{return}
    let snapshot=NSDiffableDataSourceSnapshotReference(groups)
    if !controllerInputsChanged,let previous,previous.sectionIdentifiers==snapshot.sectionIdentifiers,
       snapshot.sectionIdentifiers.allSatisfy({previous.itemIdentifiers(inSectionWithIdentifier:$0)==snapshot.itemIdentifiers(inSectionWithIdentifier:$0)}){return}
    previous=snapshot
    // Swift generics are invariant. Expose the same reference objects through
    // a stable erased controller to the Objective-C-shaped delegate method.
    if erased==nil {
      let request=NSFetchRequest<NSFetchRequestResult>()
      request.entityName=fetchRequest.entityName
      erased=NSFetchedResultsController<NSFetchRequestResult>(fetchRequest:request,managedObjectContext:managedObjectContext,sectionNameKeyPath:nil,cacheName:nil)
    }
    guard let controller=erased else{return}
    controller.fetchRequest.predicate=fetchRequest.predicate
    controller.fetchRequest.sortDescriptors=fetchRequest.sortDescriptors
    controller.fetchedObjects=rows.compactMap{$0 as? any NSFetchRequestResult}
    controller.sections=groups
    delegate.controller(controller,didChangeContentWith:snapshot)
    delegate.controllerDidChangeContent(controller)
  }
}
