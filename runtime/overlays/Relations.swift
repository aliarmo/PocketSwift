#sourceLocation(file:"PocketSwift+Relations.swift",line:1)
// Persist the identity of each linked row, not a copy of its contents.
// Resolve links only after the entire table has loaded. This also handles
// self references (e.g. a folder with a parent in the same table).
extension CodingUserInfoKey {
  static let pocketStore = CodingUserInfoKey(rawValue:"PocketSwift.modelStore")!
}
protocol PocketRelated {
  associatedtype References:Codable
  var pocketReferences:References {get}
  static func pocketResolve(_ ids:References,in store:PocketModelStore)->Self
  static func pocketResolvePresent(_ ids:References,in store:PocketModelStore)->Self?
  func pocketInsert(into context:ModelContext)
  func pocketDelete(from context:ModelContext)
}
extension PocketRelated {
  static func pocketResolvePresent(_ ids:References,in store:PocketModelStore)->Self? {
    pocketResolve(ids,in:store)
  }
}
extension PersistentModel {
  var pocketReferences:PersistentIdentifier{persistentModelID}
  static func pocketResolvePresent(_ id:PersistentIdentifier,in store:PocketModelStore)->Self?{
    store.find(Self.self,id)
  }
  static func pocketResolve(_ id:PersistentIdentifier,in store:PocketModelStore)->Self{
    guard let row=store.find(Self.self,id) else{
      preconditionFailure("A required \(Self.self) relationship has no matching row")
    }
    return row
  }
  func pocketInsert(into context:ModelContext){context.insert(self)}
  func pocketDelete(from context:ModelContext){context.delete(self)}
}
extension Optional:PocketRelated where Wrapped:PocketRelated {
  var pocketReferences:Wrapped.References?{map(\.pocketReferences)}
  static func pocketResolve(_ ids:Wrapped.References?,in store:PocketModelStore)->Self{
    ids.flatMap{Wrapped.pocketResolvePresent($0,in:store)}
  }
  func pocketInsert(into context:ModelContext){self?.pocketInsert(into:context)}
  func pocketDelete(from context:ModelContext){self?.pocketDelete(from:context)}
}
extension Array:PocketRelated where Element:PersistentModel {
  var pocketReferences:[PersistentIdentifier]{map(\.persistentModelID)}
  static func pocketResolve(_ ids:[PersistentIdentifier],in store:PocketModelStore)->Self{
    ids.compactMap{store.find(Element.self,$0)}
  }
  func pocketInsert(into context:ModelContext){for item in self{context.insert(item)}}
  func pocketDelete(from context:ModelContext){for item in reversed(){context.delete(item)}}
}

@propertyWrapper final class PocketLink<Value:PocketRelated>:Codable {
  private var initial:Value?
  private var saved:Value.References?
  private weak var store:PocketModelStore?
  init(wrappedValue:Value){initial = .some(wrappedValue)}
  var wrappedValue:Value {
    get {
      if let initial{return initial}
      guard let saved,let store else{preconditionFailure("Relationship is detached from its store")}
      let row=Value.pocketResolve(saved,in:store)
      initial = .some(row)
      return row
    }
    set{initial = .some(newValue);saved=nil}
  }
  init(from decoder:Decoder)throws {
    store=decoder.userInfo[.pocketStore] as? PocketModelStore
    saved = .some(try Value.References(from:decoder))
  }
  func encode(to encoder:Encoder)throws {
    if let initial{try initial.pocketReferences.encode(to:encoder)}
    else if let saved{try saved.encode(to:encoder)}
  }
}

// The opposite property holds a single reference or an ordered list of
// references. Project the inverse from rows in the owner's store only.
final class PocketInverse<Child:PersistentModel>:Codable {
  private var pending:[Child]=[]
  private var needsLinks=false
  private var cached:(version:UInt64,rows:[Child])?
  // A nil optional collection and an initialized but empty one are distinct.
  // Child instances still live only in their own table.
  private var explicitNil:Bool?
  private enum CodingKeys:String,CodingKey{case explicitNil}
  init(){}
  init(initial:[Child]?){
    explicitNil=initial==nil
    pending=initial ?? []
    needsLinks = !pending.isEmpty
  }
  func connect(_ link:(Child)->Void){
    guard needsLinks else{return}
    needsLinks=false
    for row in pending{link(row)}
  }
  func optionalRows<Parent:PersistentModel>(of owner:Parent,defaultNil:Bool,where matches:(Child)->Bool)->[Child]?{
    let values=rows(of:owner,where:matches)
    if !values.isEmpty{explicitNil=false;return values}
    return (explicitNil ?? defaultNil) ? nil : values
  }
  func replaceOptional<Parent:PersistentModel>(_ values:[Child]?,of owner:Parent){
    explicitNil=values==nil
    replace(values ?? [],of:owner)
  }
  func attach(_ context:ModelContext){
    let values=pending
    pending=[]
    values.pocketInsert(into:context)
  }
  func rows<Parent:PersistentModel>(of owner:Parent,where matches:(Child)->Bool)->[Child]{
    guard let store=owner.persistentModelID.store else{return pending}
    if let cached,cached.version==store.version{return cached.rows}
    let result=store.table(Child.self).rows.filter(matches)
    cached=(store.version,result)
    return result
  }
  func replace<Parent:PersistentModel>(_ rows:[Child],of owner:Parent){
    cached=nil
    needsLinks=false
    if let context=owner.modelContext{rows.pocketInsert(into:context)}
    else {pending=rows}
  }
}
