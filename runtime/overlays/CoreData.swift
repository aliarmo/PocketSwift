#sourceLocation(file: "PocketSwift+CoreData.swift", line: 1)
// A preview-local object graph. No SQLite database or CloudKit account is
// opened. Relationships use object IDs so cycles survive a JSON round trip.
let NSMergeByPropertyObjectTrumpMergePolicy = NSMergePolicy.mergeByPropertyObjectTrump
let NSMergeByPropertyStoreTrumpMergePolicy = NSMergePolicy.mergeByPropertyStoreTrump
let NSPersistentHistoryTrackingKey = "NSPersistentHistoryTrackingKey"
let NSPersistentStoreRemoteChangeNotificationPostOptionKey = "NSPersistentStoreRemoteChangeNotificationPostOptionKey"
let NSInMemoryStoreType = "InMemory"
let NSSQLiteStoreType = "SQLite"
enum NSMergePolicy {case error,mergeByPropertyObjectTrump,mergeByPropertyStoreTrump,overwrite,rollback}
enum NSManagedObjectContextConcurrencyType { case mainQueueConcurrencyType,privateQueueConcurrencyType,confinementConcurrencyType }
enum NSDeleteRule { case noActionDeleteRule,nullifyDeleteRule,cascadeDeleteRule,denyDeleteRule }
enum NSAttributeType {
  case undefinedAttributeType,integer16AttributeType,integer32AttributeType,integer64AttributeType
  case decimalAttributeType,doubleAttributeType,floatAttributeType,stringAttributeType,booleanAttributeType
  case dateAttributeType,binaryDataAttributeType,UUIDAttributeType,URIAttributeType,transformableAttributeType
}
class NSPropertyDescription {
  var name = ""
  var isOptional = false
}
final class NSAttributeDescription: NSPropertyDescription {
  var attributeType: NSAttributeType = .undefinedAttributeType
  var defaultValue: Any?
  var allowsExternalBinaryDataStorage = false
}
final class NSRelationshipDescription: NSPropertyDescription {
  weak var destinationEntity: NSEntityDescription?
  weak var inverseRelationship: NSRelationshipDescription?
  var minCount = 0, maxCount = 1
  var deleteRule: NSDeleteRule = .nullifyDeleteRule
  var isOrdered = false
  var isToMany: Bool { maxCount != 1 }
}
final class NSEntityDescription {
  var name: String?
  var managedObjectClassName: String?
  var properties: [NSPropertyDescription] = []
  var relationshipsByName: [String:NSRelationshipDescription] {
    var result = [String:NSRelationshipDescription]()
    for case let relationship as NSRelationshipDescription in properties {result[relationship.name]=relationship}
    return result
  }
  var attributesByName: [String:NSAttributeDescription] {
    var result = [String:NSAttributeDescription]()
    for case let attribute as NSAttributeDescription in properties {result[attribute.name]=attribute}
    return result
  }
  static func entity(forEntityName name:String,in context:NSManagedObjectContext)->NSEntityDescription? {
    context.model.entitiesByName[name]
  }
  static func insertNewObject(forEntityName name:String,into context:NSManagedObjectContext)->NSManagedObject {
    let type=context.classFor(name) ?? NSManagedObject.self
    let result=type.init()
    context.insert(result,name:name)
    return result
  }
}
func NSStringFromClass(_ type:NSManagedObject.Type)->String { String(describing:type) }
final class NSManagedObjectModel {
  init(){}
  init?(contentsOf url:URL){
    guard url.isFileURL, url.deletingLastPathComponent().path=="/Pocket.bundle",
          ["mom","momd"].contains(url.pathExtension) else{return nil}
    let model=pocketModel(url.deletingPathExtension().lastPathComponent)
    guard !model.entities.isEmpty else{return nil}
    entities=model.entities
  }
  var entities: [NSEntityDescription]=[]
  var entitiesByName:[String:NSEntityDescription]{
    var result=[String:NSEntityDescription]()
    for entity in entities {if let name=entity.name {result[name]=entity}}
    return result
  }
}
extension Notification.Name {
  static var NSManagedObjectContextObjectsDidChange:Self {Self("NSManagedObjectContextObjectsDidChange")}
  static var NSManagedObjectContextDidSave:Self {Self("NSManagedObjectContextDidSave")}
  static var NSPersistentStoreRemoteChange:Self {Self("NSPersistentStoreRemoteChange")}
}
typealias NSSet = Set<NSManagedObject>
extension Set where Element==NSManagedObject {
  var allObjects:[Any]{map{$0 as Any}}
  var anyObject:Any?{first}
}
struct NSManagedObjectID:Hashable,Codable {
  fileprivate var value=UUID()
  // Preview IDs are UUIDs allocated at creation, including before first save.
  var isTemporaryID:Bool{false}
  func uriRepresentation()->URL{ URL(string:"pocket-managed://local/"+value.uuidString)! }
}
private enum PocketAttribute:Codable,Equatable {
  case text(String),uuid(UUID),date(Date),flag(Bool),small(Int16),medium(Int32),large(Int64),number(Int),amount(Double),fraction(Float),decimal(Decimal),decimalNumber(Decimal),data(Data),url(URL)
  case one(NSManagedObjectID),many(Set<NSManagedObjectID>)
  case dates([Date]),strings([String])
  init?(_ value:Any?) {
    // NSNumber's dynamic casts can succeed for Bool, Int16 or Double before
    // reaching the decimal case. Preserve the declared representation and
    // the original decimal digits, including 0, 1 and large currency values.
    if let value, type(of:value) is NSDecimalNumber.Type, let n=value as? NSDecimalNumber{
      self = .decimalNumber(n.decimalValue)
      return
    }
    if let value, type(of:value)==Decimal.self,let n=value as? Decimal{
      self = .decimal(n)
      return
    }
    switch value {
    case let x as NSManagedObject:self = .one(x.objectID)
    case let x as Set<NSManagedObject>:self = .many(Set(x.map(\.objectID)))
    case let x as [Date]:self = .dates(x)
    case let x as [String]:self = .strings(x)
    case let x as String:self = .text(x)
    case let x as Date:self = .date(x)
    case let x as UUID:self = .uuid(x)
    case let x as Bool:self = .flag(x)
    case let x as Int16:self = .small(x)
    case let x as Int32:self = .medium(x)
    case let x as Int64:self = .large(x)
    case let x as Int:self = .number(x)
    case let x as Double:self = .amount(x)
    case let x as Float:self = .fraction(x)
    case let x as Data:self = .data(x)
    case let x as URL:self = .url(x)
    default:return nil
    }
  }
  var identifiers:Set<NSManagedObjectID> {
    switch self {
      case .one(let id):return [id]
      case .many(let ids):return ids
      default:return []
    }
  }
  func read(_ context:NSManagedObjectContext?)->Any? {
    switch self {
      case .text(let x):return x
      case .uuid(let x):return x
      case .date(let x):return x
      case .flag(let x):return x
      case .small(let x):return x
      case .medium(let x):return x
      case .large(let x):return x
      case .number(let x):return x
      case .amount(let x):return x
      case .fraction(let x):return x
      case .decimal(let x):return x
      case .decimalNumber(let x):return NSDecimalNumber(decimal:x)
      case .data(let x):return x
      case .url(let x):return x
      case .dates(let x):return x
      case .strings(let x):return x
      case .one(let id):return context?.objects[id]
      case .many(let ids):return Set(ids.compactMap{context?.objects[$0]})
    }
  }
}
private struct PocketManagedRow:Codable,Equatable {
  let id:NSManagedObjectID
  var entity:String
  var fields:[String:PocketAttribute]
}
protocol NSFetchRequestResult:AnyObject {}
class NSManagedObject: ObservableObject,Identifiable,Hashable,NSFetchRequestResult {
  fileprivate var row: PocketManagedRow
  fileprivate var committed=[String:PocketAttribute]()
  fileprivate(set) weak var managedObjectContext:NSManagedObjectContext?
  fileprivate(set) var isDeleted=false
  var objectID:NSManagedObjectID {row.id}
  var entity:NSEntityDescription {managedObjectContext?.model.entitiesByName[row.entity] ?? Self.entity()}
  var isInserted:Bool {managedObjectContext?.insertedObjects.contains(self) ?? false}
  var isUpdated:Bool {managedObjectContext?.updatedObjects.contains(self) ?? false}
  var hasChanges:Bool {isInserted || isUpdated || isDeleted}
  static func ==(lhs:NSManagedObject,rhs:NSManagedObject)->Bool { lhs === rhs }
  func hash(into hasher:inout Hasher){hasher.combine(ObjectIdentifier(self))}
  required init(){row=PocketManagedRow(id:NSManagedObjectID(),entity:String(describing:Self.self),fields:[:])}
  convenience init(context:NSManagedObjectContext){ self.init();context.insert(self) }
  convenience init(entity:NSEntityDescription,insertInto context:NSManagedObjectContext?){
    self.init()
    context?.insert(self,name:entity.name)
  }
  class func entity()->NSEntityDescription {
    let entity=NSEntityDescription()
    entity.name=String(describing:self)
    entity.managedObjectClassName=entity.name
    return entity
  }
  func awakeFromInsert(){}
  func awakeFromFetch(){}
  func prepareForDeletion(){}
  func willSave(){}
  func didSave(){}
  func changedValues()->[String:Any]{
    var changes=[String:Any]()
    for key in Set(row.fields.keys).union(committed.keys) where row.fields[key] != committed[key]{
      changes[key]=value(forKey:key) ?? NSNull()
    }
    return changes
  }
  func value(forKey key:String)->Any? {
    if key=="objectID" {return objectID}
    if let stored=row.fields[key]{return stored.read(managedObjectContext)}
    if let relation=managedObjectContext?.relations[row.entity]?[key],relation.isToMany{return NSSet()}
    return nil
  }
  func value(forKeyPath path:String)->Any? {
    var item:Any?=self
    for key in path.split(separator:"."){
      guard let object=item as? NSManagedObject else{return nil}
      item=object.value(forKey:String(key))
    }
    return item
  }
  func setValue(_ value:Any?,forKey key:String){pocketWrite(key,value)}
  func pocketRead<T>(_ key:String,fallback:@autoclosure ()->T)->T {
    if let item=value(forKey:key) as? T {return item}
    return fallback()
  }
  func pocketWrite(_ key:String,_ value:Any?){
    let previous=row.fields[key]
    let next=PocketAttribute(value)
    if previous==next{return}
    row.fields[key]=next
    guard let context=managedObjectContext else{return}
    context.changed(self)
    if let relation=context.relations[row.entity]?[key]{
      let removed=previous?.identifiers ?? [], added=next?.identifiers ?? []
      context.adjustInverse(self,relation,unlink:removed.subtracting(added),link:added.subtracting(removed))
    }
  }
}
