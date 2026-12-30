#sourceLocation(file:"PocketSwift+Models.swift",line:1)
// Typed Swift data in a per-preview store. Codable is synthesized by swiftc
// on the temporary model declarations. No Apple store files are opened.
// Foundation on WASI lacks the system's locale-aware Finder comparator.
// Use the standard deterministic string order in the browser query engine.
extension String.StandardComparator {
  static var localizedStandard: Self { .lexical }
}

struct PersistentIdentifier: Hashable, Codable {
  private var value = UUID()
  fileprivate weak var store:PocketModelStore?
  private enum CodingKeys:String,CodingKey { case value }
  static func == (lhs:Self,rhs:Self)->Bool { lhs.value == rhs.value }
  func hash(into hasher:inout Hasher){hasher.combine(value)}
}
protocol PersistentModel: AnyObject, Identifiable, Codable, Hashable, PocketRelated where References==PersistentIdentifier {
  var persistentModelID: PersistentIdentifier { get set }
  var pocketUnique: [AnyHashable] { get }
  func pocketInsertLinks(_ context:ModelContext)
  func pocketDeleteLinks(_ context:ModelContext)
}
extension PersistentModel {
  var pocketUnique: [AnyHashable] { [] }
  func pocketInsertLinks(_ context:ModelContext){}
  func pocketDeleteLinks(_ context:ModelContext){}
  var modelContext:ModelContext? { persistentModelID.store?.context }
  var objectID:PersistentIdentifier {persistentModelID}
  func pocketChanged() {persistentModelID.store?.changed(Self.self)}
  static func == (lhs: Self, rhs: Self) -> Bool { lhs.persistentModelID == rhs.persistentModelID }
  func hash(into hasher: inout Hasher) { hasher.combine(persistentModelID) }
}
struct PocketPredicate<Model> {
  let evaluate: (Model) -> Bool
  init(_ evaluate:@escaping (Model)->Bool){ self.evaluate=evaluate }
}
extension Sequence {
  func filter(_ predicate:PocketPredicate<Element>)throws->[Element]{filter(predicate.evaluate)}
}
struct FetchDescriptor<Model:PersistentModel> {
  var predicate:PocketPredicate<Model>?
  var sortBy:[SortDescriptor<Model>] = []
  var fetchLimit:Int?
  var fetchOffset:Int?
  var relationshipKeyPathsForPrefetching:[PartialKeyPath<Model>]=[]
  var includePendingChanges=true
  init(predicate:PocketPredicate<Model>?=nil, sortBy:[SortDescriptor<Model>]=[]) {
    self.predicate=predicate
    self.sortBy=sortBy
  }
}
protocol VersionedSchema {
  static var versionIdentifier:Schema.Version {get}
  static var models:[any PersistentModel.Type]{get}
}
protocol SchemaMigrationPlan {
  static var schemas:[any VersionedSchema.Type]{get}
  static var stages:[MigrationStage]{get}
}
enum MigrationStage {
  case lightweight(fromVersion:any VersionedSchema.Type,toVersion:any VersionedSchema.Type)
}
// SwiftData is imported as part of the shared framework bridge. Keep the
// qualified spelling for projects that also define application schemas.
typealias PocketSchemaType = Schema
enum SwiftData {
  typealias Schema = PocketSchemaType
}
struct Schema {
  struct Version:Hashable,CustomStringConvertible {
    let major,minor,patch:Int
    init(_ major:Int,_ minor:Int,_ patch:Int) {self.major=major;self.minor=minor;self.patch=patch}
    var description:String{"\(major).\(minor).\(patch)"}
  }
  let version:Version?
  let models:[any PersistentModel.Type]
  init(_ types:[any PersistentModel.Type],version:Version?=nil) { models=types;self.version=version }
  init(versionedSchema:any VersionedSchema.Type) {
    models=versionedSchema.models
    version=versionedSchema.versionIdentifier
  }
}
struct ModelConfiguration {
  enum GroupContainer { case none,automatic,identifier(String) }
  enum CloudKitDatabase { case none,automatic,`private`(String) }
  let groupContainer:GroupContainer
  let cloudKitDatabase:CloudKitDatabase
  var name:String
  // Stable locator in the preview's storage namespace. The backing store
  // is a collection of typed archives, not a native SQLite database.
  var url:URL {
    URL(fileURLWithPath:"/Pocket.storage/Library/Models",isDirectory:true)
      .appendingPathComponent(name.replacingOccurrences(of:"/",with:"_")+".store")
  }
  var isStoredInMemoryOnly:Bool
  let allowsSave:Bool
  init(inMemory:Bool){self.init(isStoredInMemoryOnly:inMemory)}
  init(_ name:String?=nil,schema:Schema?=nil,isStoredInMemoryOnly:Bool=false,allowsSave:Bool=true,groupContainer:GroupContainer = .automatic,cloudKitDatabase:CloudKitDatabase = .automatic) {
    self.groupContainer=groupContainer
    self.cloudKitDatabase=cloudKitDatabase
    self.name=name ?? "default"
    self.isStoredInMemoryOnly=isStoredInMemoryOnly
    self.allowsSave=allowsSave
  }
}
private protocol PocketTable {
  var name:String {get}
  func archive() throws -> Data
}
private final class ModelTable<Item:PersistentModel>:PocketTable {
  let name=String(reflecting:Item.self)
  var rows:[Item]=[]
  var positions:[PersistentIdentifier:Int]=[:]
  init(_ store:PocketModelStore,defaults:UserDefaults?){
    guard let data=defaults?.data(forKey:name) ?? store.snapshot[name] else {return}
    let decoder=JSONDecoder()
    decoder.userInfo[.pocketStore]=store
    rows=(try? decoder.decode([Item].self,from:data)) ?? []
    for (index,row) in rows.enumerated() {
      row.persistentModelID.store=store
      positions[row.persistentModelID]=index
    }
  }
  func archive() throws -> Data { try JSONEncoder().encode(rows) }
}
final class PocketModelStore {
  private static var active:[String:PocketModelStore]=[:]
  private(set) var version:UInt64=0
  private var dirty:Set<ObjectIdentifier>=[]
  fileprivate var deleting:Set<PersistentIdentifier>=[]
  private let defaults:UserDefaults?
  var undoManager:UndoManager?
  private let allowsSave:Bool
  private var tables:[ObjectIdentifier:any PocketTable]=[:]
  fileprivate var snapshot:[String:Data]=[:]
  fileprivate weak var owner:ModelContext?
  var context:ModelContext{owner ?? ModelContext(store:self)}
  private init(_ name:String?,allowsSave:Bool=true) {
    self.allowsSave=allowsSave
    defaults=name.flatMap{UserDefaults(suiteName:"PocketSwift.Models."+$0)}
  }
  static func open(_ config:ModelConfiguration)->PocketModelStore {
    if config.isStoredInMemoryOnly {return PocketModelStore(nil,allowsSave:config.allowsSave)}
    if !config.allowsSave {return PocketModelStore(config.name,allowsSave:false)}
    if let found=active[config.name] {return found}
    let store=PocketModelStore(config.name)
    active[config.name]=store
    SwiftUI.flushModelChanges={
      for store in active.values where store.hasChanges {try? store.save()}
    }
    return store
  }
  func changed<T:PersistentModel>(_ type:T.Type){
    version &+= 1
    dirty.insert(ObjectIdentifier(type))
  }
  var hasChanges:Bool {!dirty.isEmpty}
  fileprivate func table<T:PersistentModel>(_ type:T.Type) -> ModelTable<T> {
    let key=ObjectIdentifier(type)
    if let existing=tables[key] as? ModelTable<T> {return existing}
    let table=ModelTable<T>(self,defaults:defaults)
    tables[key]=table
    return table
  }
  func find<T:PersistentModel>(_ type:T.Type,_ id:PersistentIdentifier)->T?{
    let t=table(type)
    return t.positions[id].map{t.rows[$0]}
  }
  func save() throws {
    guard hasChanges else {return}
    guard allowsSave else{throw CocoaError(.fileWriteNoPermission)}
    let changed=dirty.compactMap{tables[$0]}
    let records=try changed.map{($0.name,try $0.archive())}
    apply(records.map{($0.0,Optional($0.1))})
  }
  // Register a group only for tables written together. Capture bytes from
  // the preceding commit so a delete can restore both ends of a relationship.
  private func apply(_ records:[(String,Data?)],restoring:Bool=false){
    if let manager=undoManager,manager.isUndoRegistrationEnabled{
      let before=records.map{($0.0,defaults?.data(forKey:$0.0) ?? snapshot[$0.0])}
      manager.record{[weak self] in self?.apply(before,restoring:true)}
    }
    for (name,data) in records {
      if let defaults {defaults.set(data,forKey:name)}
      else {snapshot[name]=data}
    }
    if restoring{
      tables.removeAll(keepingCapacity:true)
      version &+= 1
    }
    dirty.removeAll(keepingCapacity:true)
  }
  func rollback() {
    guard hasChanges else{return}
    tables.removeAll(keepingCapacity:true)
    dirty.removeAll(keepingCapacity:true)
    version &+= 1
  }
}

final class ModelContainer {
  private enum ConfigurationError:Error {case cloudUnavailable,appGroupUnavailable}
  fileprivate let store:PocketModelStore
  lazy var mainContext = ModelContext(self)
  let configurations:[ModelConfiguration]
  fileprivate init(_ store:PocketModelStore,configurations:[ModelConfiguration]=[]) {
    self.store=store
    self.configurations=configurations
  }
  // A browser preview opens a separate local store at the requested version.
  // Never read another version as the new schema or run a migration on user data.
  convenience init(for schema:Schema, migrationPlan:(any SchemaMigrationPlan.Type)?=nil, configurations:[ModelConfiguration]) throws {
    for requested in configurations {
      if case .private = requested.cloudKitDatabase {throw ConfigurationError.cloudUnavailable}
      if case .identifier = requested.groupContainer {throw ConfigurationError.appGroupUnavailable}
    }
    var config=configurations.first ?? ModelConfiguration()
    if let version=schema.version { config.name+=".v"+version.description }
    self.init(.open(config),configurations:configurations)
  }
  convenience init(for schema:Schema, migrationPlan:(any SchemaMigrationPlan.Type)?=nil, configurations:ModelConfiguration...) throws {
    try self.init(for:schema,migrationPlan:migrationPlan,configurations:configurations)
  }
  convenience init(for models:any PersistentModel.Type..., configurations:ModelConfiguration...) throws {
    try self.init(for:Schema(models),configurations:configurations)
  }
}
protocol ModelActor:Actor {
  var modelContainer:ModelContainer {get}
  var modelContext:ModelContext {get}
}
final class ModelContext {
  fileprivate let store:PocketModelStore
  var undoManager:UndoManager? {
    get{store.undoManager}
    set{store.undoManager=newValue}
  }
  var autosaveEnabled=true
  var container:ModelContainer { ModelContainer(store) }
  fileprivate init(store:PocketModelStore){
    self.store=store
    if store.owner==nil{store.owner=self}
  }
  convenience init(_ container:ModelContainer){self.init(store:container.store)}
  func insert<T:PersistentModel>(_ model:T) {
    let table=store.table(T.self)
    let unique=model.pocketUnique
    let existing=table.positions[model.persistentModelID] ?? (unique.isEmpty ? nil : table.rows.firstIndex{row in
      zip(unique,row.pocketUnique).contains(where:{$0.0==$0.1})
    })
    if let index=existing{
      if table.rows[index] === model {return}
      model.persistentModelID=table.rows[index].persistentModelID
      table.rows[index].persistentModelID.store=nil
      table.rows[index]=model
    }else{
      table.positions[model.persistentModelID]=table.rows.count
      table.rows.append(model)
    }
    model.persistentModelID.store=store
    store.changed(T.self)
    model.pocketInsertLinks(self)
  }
  func delete<T:PersistentModel>(_ model:T) {
    let table=store.table(T.self)
    let id=model.persistentModelID
    guard table.positions[id] != nil,store.deleting.insert(id).inserted else{return}
    defer{store.deleting.remove(id)}
    model.pocketDeleteLinks(self)
    guard let index=table.positions.removeValue(forKey:id) else{return}
    table.rows.remove(at:index).persistentModelID.store=nil
    for i in index..<table.rows.count { table.positions[table.rows[i].persistentModelID]=i }
    store.changed(T.self)
  }
  func delete<T:PersistentModel>(model:T.Type, where predicate:PocketPredicate<T>?=nil) throws {
    for row in store.table(model).rows.reversed() where predicate?.evaluate(row) ?? true {delete(row)}
  }
  func fetch<T:PersistentModel>(_ descriptor:FetchDescriptor<T>) throws -> [T] {
    var values=store.table(T.self).rows
    if let filter=descriptor.predicate {values=values.filter(filter.evaluate)}
    if !descriptor.sortBy.isEmpty {values.sort(using:descriptor.sortBy)}
    if let offset=descriptor.fetchOffset,offset>0 {values=Array(values.dropFirst(offset))}
    if let limit=descriptor.fetchLimit,limit>0 {values=Array(values.prefix(limit))}
    for key in descriptor.relationshipKeyPathsForPrefetching {
      for value in values{_ = value[keyPath:key]}
    }
    return values
  }
  func fetchCount<T:PersistentModel>(_ descriptor:FetchDescriptor<T>) throws -> Int {
    try fetch(descriptor).count
  }
  var hasChanges:Bool {store.hasChanges}
  func save() throws {try store.save()}
  func transaction(block:() throws->Void) throws {
    do {try block();try save()}
    catch {rollback();throw error}
  }
  func rollback(){store.rollback()}
}

private var selectedContext:ModelContext?
private let previewContainer=ModelContainer(.open(ModelConfiguration()))
extension EnvironmentValues {
  var modelContext:ModelContext { selectedContext ?? previewContainer.mainContext }
}
@propertyWrapper final class Query<Model:PersistentModel,Result:RangeReplaceableCollection>:SwiftUI.Slot where Result.Element==Model {
  private var context:ModelContext?
  private var cached:(generation:UInt64,rows:Result)?
  private let descriptor:FetchDescriptor<Model>
  init(_ descriptor:FetchDescriptor<Model>,animation:Animation?=nil){self.descriptor=descriptor}
  convenience init(filter:PocketPredicate<Model>?=nil,sort:[SortDescriptor<Model>]=[],animation:Animation?=nil){
    self.init(FetchDescriptor(predicate:filter,sortBy:sort),animation:animation)
  }
  convenience init<Value:Comparable>(filter:PocketPredicate<Model>?=nil,sort:KeyPath<Model,Value>,order:SortOrder = .forward,animation:Animation?=nil){
    self.init(filter:filter,sort:[SortDescriptor(sort,order:order)],animation:animation)
  }
  func attach(_ key:UInt64){context=SwiftUI.environmentValues.modelContext;cached=nil}
  var wrappedValue:Result{
    let source=context ?? SwiftUI.environmentValues.modelContext
    // @Query is dynamic view state. Keep its membership stable throughout a
    // single action (e.g. remove selected rows, then report how many).
    // Explicit context.fetch calls still see writes immediately. A retained
    // task crossing a render must observe the next generation's results.
    if let cached,cached.generation==SwiftUI.renderGeneration {return cached.rows}
    let rows=Result((try? source.fetch(descriptor)) ?? [])
    cached=(SwiftUI.renderGeneration,rows)
    return rows
  }
}
private struct ModelScope:SwiftUI.Primitive {
  let content:any View
  let container:ModelContainer?
  let inMemory:Bool
  func emit(_ parent:UInt32,_ key:UInt64){
    let active = container ?? SwiftUI.retainObject(key){
      inMemory ? ModelContainer(.open(ModelConfiguration(isStoredInMemoryOnly:true))) : previewContainer
    }
    let saved=selectedContext
    selectedContext=active.mainContext
    defer {selectedContext=saved}
    content.emit(parent,SwiftUI.path(key,43))
  }
}
extension View {
  func modelContainer(for types:[any PersistentModel.Type],inMemory:Bool=false) -> some View {
    ModelScope(content:self,container:nil,inMemory:inMemory)
  }
  func modelContainer(for type:any PersistentModel.Type,inMemory:Bool=false) -> some View {
    modelContainer(for:[type],inMemory:inMemory)
  }
  func modelContainer(_ container:ModelContainer) -> some View {
    ModelScope(content:self,container:container,inMemory:false)
  }
}
private struct ModelScene:Scene {let root:any View}
extension Scene {
  func modelContainer(for types:[any PersistentModel.Type],inMemory:Bool=false) -> some Scene {
    ModelScene(root:ModelScope(content:root,container:nil,inMemory:inMemory))
  }
  func modelContainer(for type:any PersistentModel.Type,inMemory:Bool=false) -> some Scene {
    modelContainer(for:[type],inMemory:inMemory)
  }
  func modelContainer(_ container:ModelContainer) -> some Scene {
    ModelScene(root:ModelScope(content:root,container:container,inMemory:false))
  }
}
