#sourceLocation(file:"PocketSwift+ManagedStore.swift",line:1)
private let pocketEntityTypes:[String:NSManagedObject.Type]=[__POCKET_ENTITIES__]
private enum PocketStoreError:Swift.Error {case incompatibleModel,invalidObject,deleteDenied,unsupportedPredicate,pendingChanges,conflict}
// Keep local stores available when a project configures optional cloud
// mirroring. No account access, remote events or history are simulated.
final class NSPersistentCloudKitContainerOptions {
  let containerIdentifier:String
  init(containerIdentifier:String){self.containerIdentifier=containerIdentifier}
}
final class NSPersistentStoreCoordinator {
  let managedObjectModel:NSManagedObjectModel
  private struct Observer {weak var context:NSManagedObjectContext?}
  private var observers=[Observer]()
  fileprivate private(set) var records=[PocketManagedRow]()
  fileprivate private(set) var revision:UInt64=0
  init(managedObjectModel:NSManagedObjectModel){self.managedObjectModel=managedObjectModel}
  fileprivate func observe(_ context:NSManagedObjectContext){
    observers.removeAll{$0.context==nil || $0.context === context}
    observers.append(Observer(context:context))
  }
  fileprivate func commit(_ rows:[PocketManagedRow],from writer:NSManagedObjectContext){
    if records==rows {writer.revision=revision;return}
    records=rows
    revision &+= 1
    writer.revision=revision
    observers.removeAll{$0.context==nil}
    for entry in observers {
      if let reader=entry.context,reader !== writer,reader.automaticallyMergesChangesFromParent{
        // Never discard an outstanding local conflict during automatic
        // delivery. The next explicit save can still report it.
        try? reader.mergeStoreChanges()
      }
    }
  }
}
final class NSPersistentCloudKitContainer:NSPersistentContainer {}
final class NSPersistentStoreDescription {
  var cloudKitContainerOptions:NSPersistentCloudKitContainerOptions?
  var url:URL?
  var type = NSSQLiteStoreType
  var shouldMigrateStoreAutomatically=true
  var shouldInferMappingModelAutomatically=true
  var shouldAddStoreAsynchronously=false
  var isReadOnly=false
  init(){}
  init(url:URL){self.url=url}
  func setOption(_ value:Any?,forKey key:String){}
}
class NSPersistentContainer {
  class func defaultDirectoryURL()->URL{URL(fileURLWithPath:"/Pocket.storage/Library",isDirectory:true)}
  let name:String
  let managedObjectModel:NSManagedObjectModel
  let persistentStoreCoordinator:NSPersistentStoreCoordinator
  let viewContext:NSManagedObjectContext
  var persistentStoreDescriptions=[NSPersistentStoreDescription()]
  init(name:String,managedObjectModel provided:NSManagedObjectModel?=nil){
    let model=provided ?? pocketModel(name)
    self.name=name
    managedObjectModel=model
    persistentStoreCoordinator=NSPersistentStoreCoordinator(managedObjectModel:model)
    viewContext=NSManagedObjectContext(concurrencyType:.mainQueueConcurrencyType)
    viewContext.persistentStoreCoordinator=persistentStoreCoordinator
    viewContext.configure(model)
  }
  func loadPersistentStores(completionHandler:(NSPersistentStoreDescription,Swift.Error?)->Void){
    let description=persistentStoreDescriptions.first ?? NSPersistentStoreDescription()
    let local = description.type == NSInMemoryStoreType || description.url?.path == "/dev/null"
    let store=local ? nil:UserDefaults(suiteName:"PocketSwift.CoreData."+name+(description.url?.path ?? ""))
    do{
      try viewContext.open(store,readOnly:description.isReadOnly)
      completionHandler(description,nil)
    }catch{completionHandler(description,error)}
  }
  func newBackgroundContext()->NSManagedObjectContext{viewContext.sibling()}
  func performBackgroundTask(_ block:@escaping (NSManagedObjectContext)->Void){
    // WASI has one event loop. A separate identity map isolates pending
    // edits even though the actual work is serialized onto that loop.
    DispatchQueue.main.async{block(self.newBackgroundContext())}
  }
}
protocol PocketManagedSaveHook:AnyObject {func _pocketWillSave()}
final class NSManagedObjectContext {
  var persistentStoreCoordinator:NSPersistentStoreCoordinator?
  let concurrencyType:NSManagedObjectContextConcurrencyType
  var automaticallyMergesChangesFromParent=false
  var mergePolicy:Any=NSMergePolicy.error
  var undoManager:UndoManager?
  var name:String?
  private var defaults:UserDefaults?
  private var readOnly=false
  private var snapshot=[PocketManagedRow]()
  fileprivate var revision:UInt64=0
  private var order=[NSManagedObjectID]()
  private var removed=[NSManagedObjectID:NSManagedObject]()
  fileprivate var objects=[NSManagedObjectID:NSManagedObject]()
  fileprivate var model=NSManagedObjectModel()
  fileprivate var relations=[String:[String:NSRelationshipDescription]]()
  private(set) var insertedObjects=Set<NSManagedObject>()
  private(set) var updatedObjects=Set<NSManagedObject>()
  private(set) var deletedObjects=Set<NSManagedObject>()
  private var processing=false
  private var pending=false
  var hasChanges:Bool{!insertedObjects.isEmpty || !updatedObjects.isEmpty || !deletedObjects.isEmpty}
  var registeredObjects:Set<NSManagedObject>{Set(objects.values)}
  init(concurrencyType:NSManagedObjectContextConcurrencyType = .mainQueueConcurrencyType){self.concurrencyType=concurrencyType}

  fileprivate func configure(_ model:NSManagedObjectModel){
    self.model=model
    relations=model.entitiesByName.mapValues(\.relationshipsByName)
    persistentStoreCoordinator?.observe(self)
  }
  fileprivate func classFor(_ entity:String)->NSManagedObject.Type?{
    let name=model.entitiesByName[entity]?.managedObjectClassName ?? entity
    return pocketEntityTypes[String(name.split(separator:".").last ?? "")] ?? pocketEntityTypes[entity]
  }
  fileprivate func open(_ store:UserDefaults?,readOnly:Bool)throws{
    defaults=store
    self.readOnly=readOnly
    if let data=store?.data(forKey:"records"){
      let records=try JSONDecoder().decode([PocketManagedRow].self,from:data)
      guard records.allSatisfy({classFor($0.entity) != nil}),
            Set(records.map(\.id)).count==records.count else {throw PocketStoreError.incompatibleModel}
      snapshot=records
    }
    restore()
    persistentStoreCoordinator?.commit(snapshot,from:self)
  }
  fileprivate func sibling()->NSManagedObjectContext{
    let copy=NSManagedObjectContext(concurrencyType:.privateQueueConcurrencyType)
    copy.persistentStoreCoordinator=persistentStoreCoordinator
    copy.configure(model)
    copy.defaults=defaults
    copy.readOnly=readOnly
    copy.snapshot=persistentStoreCoordinator?.records ?? snapshot
    copy.revision=persistentStoreCoordinator?.revision ?? revision
    copy.restore()
    return copy
  }
  fileprivate func mergeStoreChanges()throws{
    guard let store=persistentStoreCoordinator,revision != store.revision else{return}
    let incoming=store.records
    let policy=mergePolicy as? NSMergePolicy ?? .error
    if !hasChanges && removed.isEmpty {
      snapshot=incoming
      revision=store.revision
      restore()
    } else {
      let baseline=Dictionary(uniqueKeysWithValues:snapshot.map{($0.id,$0)})
      let incomingByID=Dictionary(uniqueKeysWithValues:incoming.map{($0.id,$0)})
      if policy == .error {
        for object in updatedObjects.union(deletedObjects) {
          let id=object.objectID
          if baseline[id]?.fields != incomingByID[id]?.fields {throw PocketStoreError.conflict}
        }
      }
      let oldOrder=order
      var added=[NSManagedObject]()
      order.removeAll(keepingCapacity:true)
      for record in incoming {
        let id=record.id
        if let deletion=removed[id] {
          guard (policy == .mergeByPropertyStoreTrump || policy == .rollback),
                record.fields != baseline[id]?.fields else{continue}
          removed[id]=nil
          deletedObjects.remove(deletion)
          deletion.isDeleted=false
          objects[id]=deletion
        }
        guard let type=classFor(record.entity) else{continue}
        let object=objects[id] ?? type.init()
        if objects[id]==nil{added.append(object)}
        var row=record
        if updatedObjects.contains(object) {
          let original=object.committed,local=object.row.fields
          if policy == .overwrite {row=object.row}
          else if policy != .rollback || original==record.fields {
            for key in Set(local.keys).union(original.keys) where local[key] != original[key] {
              if policy != .mergeByPropertyStoreTrump || original[key]==record.fields[key] {
                row.fields[key]=local[key]
              }
            }
          }
          if row.fields==record.fields{updatedObjects.remove(object)}
        }
        object.row=row
        object.managedObjectContext=self
        object.committed=record.fields
        objects[id]=object
        order.append(id)
      }
      for id in oldOrder where incomingByID[id]==nil {
        guard let object=objects[id] else{continue}
        if insertedObjects.contains(object) ||
           updatedObjects.contains(object) && (policy == .mergeByPropertyObjectTrump || policy == .overwrite) {
          order.append(id)
        }else{
          updatedObjects.remove(object)
          object.managedObjectContext=nil
          objects[id]=nil
        }
      }
      snapshot=incoming
      revision=store.revision
      for object in added{object.awakeFromFetch()}
    }
    pending=true
    processPendingChanges()
  }
  // Reuse living instances on rollback so a view holding an object sees
  // its restored values. Resolve edges only after all identities exist.
  private func restore(){
    var restored=[NSManagedObjectID:NSManagedObject]()
    order=[]
    for record in snapshot{
      guard let type=classFor(record.entity) else{continue}
      let object=objects[record.id] ?? removed[record.id] ?? type.init()
      object.row=record
      object.committed=record.fields
      object.managedObjectContext=self
      object.isDeleted=false
      restored[record.id]=object
      order.append(record.id)
    }
    for (id,item) in objects where restored[id]==nil{item.managedObjectContext=nil}
    objects=restored
    clearChanges()
    for object in objects.values{object.awakeFromFetch()}
  }
  private func clearChanges(){
    insertedObjects.removeAll(keepingCapacity:true)
    updatedObjects.removeAll(keepingCapacity:true)
    deletedObjects.removeAll(keepingCapacity:true)
    removed.removeAll(keepingCapacity:true)
  }
  func registeredObject(for id:NSManagedObjectID)->NSManagedObject?{objects[id]}
  func object(with id:NSManagedObjectID)->NSManagedObject{
    if let object=objects[id] ?? removed[id] {return object}
    // An async diff can still refer to a deleted object. Do not silently
    // insert it again or return some other row.
    let missing=NSManagedObject()
    missing.row=PocketManagedRow(id:id,entity:"",fields:[:])
    missing.isDeleted=true
    return missing
  }
  func obtainPermanentIDs(for items:[NSManagedObject])throws{
    for item in items where item.managedObjectContext !== self || item.isDeleted {throw PocketStoreError.invalidObject}
  }
  func existingObject(with id:NSManagedObjectID)throws->NSManagedObject{
    guard let item=objects[id] else{throw PocketStoreError.invalidObject}
    return item
  }
  func insert(_ object:NSManagedObject){insert(object,name:nil)}
  fileprivate func insert(_ object:NSManagedObject,name:String?){
    guard object.managedObjectContext==nil else{return}
    if let name{object.row.entity=name}
    if let description=model.entitiesByName[object.row.entity]{
      for (key,attribute) in description.attributesByName where object.row.fields[key]==nil {
        if let value=attribute.defaultValue{
          var converted:Any=value
          if let number=value as? Int{
            switch attribute.attributeType{
              case .integer16AttributeType:converted=Int16(clamping:number)
              case .integer32AttributeType:converted=Int32(clamping:number)
              case .integer64AttributeType:converted=Int64(number)
              case .doubleAttributeType:converted=Double(number)
              case .floatAttributeType:converted=Float(number)
              default:break
            }
          }
          object.row.fields[key]=PocketAttribute(converted)
        }
      }
    }
    objects[object.objectID]=object
    order.append(object.objectID)
    object.managedObjectContext=self
    object.isDeleted=false
    insertedObjects.insert(object)
    pending=true
    object.awakeFromInsert()
  }
  fileprivate func changed(_ object:NSManagedObject){
    guard !object.isDeleted else{return}
    if !insertedObjects.contains(object){updatedObjects.insert(object)}
    pending=true
  }
  fileprivate func adjustInverse(_ owner:NSManagedObject,_ relation:NSRelationshipDescription,
    unlink:Set<NSManagedObjectID>,link:Set<NSManagedObjectID>){
    guard let inverse=relation.inverseRelationship else{return}
    let key=inverse.name
    for id in unlink.union(link){
      guard let other=objects[id] else{continue}
      let add=link.contains(id)
      var references=other.row.fields[key]?.identifiers ?? []
      if inverse.isToMany{
        if add{references.insert(owner.objectID)}else{references.remove(owner.objectID)}
        other.row.fields[key] = .many(references)
      }else if add{
        for oldID in references where oldID != owner.objectID {
          guard let old=objects[oldID] else{continue}
          var back=old.row.fields[relation.name]?.identifiers ?? []
          back.remove(id)
          old.row.fields[relation.name]=relation.isToMany ? .many(back):nil
          changed(old)
        }
        other.row.fields[key] = .one(owner.objectID)
      }else if references.contains(owner.objectID){
        other.row.fields[key]=nil
      }
      changed(other)
    }
  }
  func delete(_ object:NSManagedObject){
    var work=[object]
    while let item=work.popLast(){
      guard item.managedObjectContext === self,!item.isDeleted else{continue}
      item.prepareForDeletion()
      item.isDeleted=true
      pending=true
      updatedObjects.remove(item)
      if insertedObjects.remove(item)==nil {deletedObjects.insert(item)}
      removed[item.objectID]=item
      objects[item.objectID]=nil
      for (key,relation) in relations[item.row.entity] ?? [:] {
        guard let ids=item.row.fields[key]?.identifiers else{continue}
        if relation.deleteRule == .cascadeDeleteRule{
          work.append(contentsOf:ids.compactMap{objects[$0]})
        }else if relation.deleteRule == .nullifyDeleteRule{
          adjustInverse(item,relation,unlink:ids,link:[])
        }
      }
    }
  }
  func processPendingChanges(){
    guard pending,!processing else{return}
    processing=true
    pending=false
    NotificationCenter.default.post(name:.NSManagedObjectContextObjectsDidChange,object:self)
    processing=false
  }
  private func remember(_ records:[PocketManagedRow],deleted:[NSManagedObjectID:NSManagedObject]){
    guard let manager=undoManager,manager.isUndoRegistrationEnabled else{return}
    manager.record{[weak self] in
      guard let self else{return}
      let keep=Set(records.map(\.id))
      self.remember(self.snapshot,deleted:self.objects.filter{!keep.contains($0.key)})
      self.snapshot=records
      self.removed.merge(deleted){_,prior in prior}
      self.rollback()
      if let data=try? JSONEncoder().encode(records){self.defaults?.set(data,forKey:"records")}
      self.persistentStoreCoordinator?.commit(records,from:self)
      NotificationCenter.default.post(name:.NSManagedObjectContextDidSave,object:self)
    }
  }
  func save() throws{
    guard hasChanges || !removed.isEmpty else{return}
    guard !readOnly else{throw CocoaError(.fileWriteNoPermission)}
    try mergeStoreChanges()
    let affected=insertedObjects.union(updatedObjects).union(deletedObjects)
    for item in affected{
      if let hook=item as? any PocketManagedSaveHook{hook._pocketWillSave()}
      else{item.willSave()}
    }
    for item in deletedObjects{
      for (key,rule) in relations[item.row.entity] ?? [:] where rule.deleteRule == .denyDeleteRule {
        if item.row.fields[key]?.identifiers.contains(where:{objects[$0] != nil})==true{throw PocketStoreError.deleteDenied}
      }
    }
    order.removeAll{objects[$0]==nil}
    let records=order.compactMap{objects[$0]?.row}
    if let defaults{defaults.set(try JSONEncoder().encode(records),forKey:"records")}
    remember(snapshot,deleted:removed)
    snapshot=records
    for item in affected where !item.isDeleted{item.committed=item.row.fields}
    for item in removed.values{item.managedObjectContext=nil}
    clearChanges()
    persistentStoreCoordinator?.commit(records,from:self)
    for item in affected{item.didSave()}
    processPendingChanges()
    NotificationCenter.default.post(name:.NSManagedObjectContextDidSave,object:self)
  }
  func rollback(){
    if let store=persistentStoreCoordinator,revision != store.revision{
      snapshot=store.records
      revision=store.revision
    }
    restore()
    pending=true
    processPendingChanges()
  }
  func reset(){
    for item in objects.values{item.managedObjectContext=nil}
    objects.removeAll()
    removed.removeAll()
    rollback()
  }
  func perform(_ action:@escaping ()->Void){action()}
  func refreshAllObjects(){
    guard !hasChanges else{return}
    if let store=persistentStoreCoordinator,revision != store.revision{try? mergeStoreChanges()}
    else if let store=defaults {try? open(store,readOnly:readOnly)} else{restore()}
    processPendingChanges()
  }
  func performAndWait<T>(_ action:()throws->T)rethrows->T{try action()}
  fileprivate func rows<T>(_ request:NSFetchRequest<T>) -> [T]{
    order.compactMap{ key in
      guard let object=objects[key],request.entityName==nil||request.entityName==object.row.entity else{return nil}
      return object as? T
    }
  }
}
private enum PocketContextKey: EnvironmentKey {
  static let defaultValue=NSManagedObjectContext()
}
extension EnvironmentValues {
  var managedObjectContext:NSManagedObjectContext {
    get{self[PocketContextKey.self]}
    set{self[PocketContextKey.self]=newValue}
  }
}
