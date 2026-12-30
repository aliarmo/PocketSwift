#sourceLocation(file:"PocketSwift+ManagedFetch.swift",line:1)
// Fetching and SwiftUI both use this comparator. Keep the original insertion
// order for equal keys. Never evaluate strings as Swift or Foundation code.
private func pocketScalar(_ value:Any?)->Any?{
  // Unbox Any? before testing the underlying value. Otherwise Optional<Any>
  // itself conforms to PocketOptional, leaving typed key paths boxed.
  guard var raw=value else{return nil}
  while let item=raw as? PocketOptional {
    guard let unwrapped=item.pocketWrapped else{return nil}
    raw=unwrapped
  }
  return raw
}
private protocol PocketOptional {var pocketWrapped:Any?{get}}
extension Optional:PocketOptional {var pocketWrapped:Any?{self.map{$0 as Any}}}
private func pocketNumber(_ value:Any)->Decimal?{
  if type(of:value) is NSDecimalNumber.Type,let n=value as? NSDecimalNumber{return n.decimalValue}
  switch value{
    case let x as Int:return Decimal(x)
    case let x as Int16:return Decimal(Int(x))
    case let x as Int32:return Decimal(Int(x))
    case let x as Int64:return Decimal(x)
    case let x as Double:return x.isFinite ? Decimal(x):nil
    case let x as Float:return x.isFinite ? Decimal(Double(x)):nil
    case let x as Decimal:return x
    case let x as Bool:return x ? 1:0
    case let x as NSNumber:return x.decimalValue
    default:return nil
  }
}
private func pocketCompare(_ left:Any?,_ right:Any?)->Int{
  let a=pocketScalar(left),b=pocketScalar(right)
  guard let a else{return b==nil ? 0:-1}
  guard let b else{return 1}
  func ordered<T:Comparable>(_ x:T,_ y:T)->Int{x==y ? 0:x<y ? -1:1}
  if let x=a as? String,let y=b as? String{return ordered(x,y)}
  if let x=a as? Date,let y=b as? Date{return ordered(x,y)}
  if let x=a as? UUID,let y=b as? UUID{return ordered(x.uuidString,y.uuidString)}
  if let x=a as? NSManagedObject,let y=b as? NSManagedObject{return ordered(x.objectID.value.uuidString,y.objectID.value.uuidString)}
  if let x=pocketNumber(a),let y=pocketNumber(b){return ordered(x,y)}
  return ordered(String(describing:a),String(describing:b))
}
struct PocketManagedSort<Root:NSManagedObject>{
  let order:SortOrder
  let project:(Root)->Any?
  init<Value>(_ field:KeyPath<Root,Value>,order:SortOrder = .forward){
    self.order=order
    project={$0[keyPath:field]}
  }
}
class NSSortDescriptor{
  let ascending:Bool
  let key:String?
  private let value:(Any)->Any?
  private var compare:((Any,Any)->Int)?
  init<T>(_ descriptor:PocketManagedSort<T>){
    key=nil
    ascending=descriptor.order == .forward
    value={item in guard let object=item as? T else{return nil};return descriptor.project(object)}
  }
  init<T>(_ descriptor:SortDescriptor<T>){
    key=nil
    ascending=descriptor.order == .forward
    value={_ in nil}
    compare={left,right in
      guard let lhs=left as? T,let rhs=right as? T else{return 0}
      return descriptor.compare(lhs,rhs).rawValue
    }
  }
  init(key:String?,ascending:Bool){
    self.key=key
    self.ascending=ascending
    value={($0 as? NSManagedObject)?.value(forKeyPath:key ?? "")}
  }
  init<Model,Value>(keyPath:KeyPath<Model,Value>,ascending:Bool){
    key=nil
    self.ascending=ascending
    value={($0 as? Model)?[keyPath:keyPath]}
  }
  fileprivate func order(_ a:Any,_ b:Any)->Int{
    if let compare{return compare(a,b)}
    let comparison=pocketCompare(value(a),value(b))
    return ascending ? comparison:-comparison
  }
}
extension Set where Element == NSManagedObject {
  func sortedArray(using descriptors:[NSSortDescriptor])->[Any]{
    sorted{a,b in
      for descriptor in descriptors{
        let result=descriptor.order(a,b)
        if result != 0{return result<0}
      }
      return false
    }
  }
}
private typealias PocketTest=(Any?)->Bool
private struct PocketTestParser{
  var tokens=[String]()
  var arguments:[Any]
  var index=0
  var argumentIndex=0
  var valid=true
  init(_ format:String,_ arguments:[Any]){
    self.arguments=arguments
    guard format.utf8.count<=4096 else{valid=false;return}
    let characters=Array(format)
    var i=0
    while i<characters.count{
      let first=characters[i]
      i+=1
      if first.isWhitespace{continue}
      let start=i-1
      if first=="'" || first=="\""{
        while i<characters.count && characters[i] != first{i+=1}
        guard i<characters.count else{valid=false;return}
        i+=1
      }else if "=!<>".contains(first){
        if i<characters.count && "=<>".contains(characters[i]){i+=1}
      }else if first != "(" && first != ")"{
        while i<characters.count && !characters[i].isWhitespace && !"()=!<>".contains(characters[i]){i+=1}
      }
      tokens.append(String(characters[start..<i]))
      if tokens.count>256{valid=false;return}
    }
  }
  mutating func take()->String{
    guard index<tokens.count else{valid=false;return ""}
    defer{index+=1}
    return tokens[index]
  }
  mutating func accept(_ token:String)->Bool{
    if index<tokens.count && tokens[index].uppercased()==token{index+=1;return true}
    return false
  }
  mutating func argument()->Any?{
    guard argumentIndex<arguments.count else{valid=false;return nil}
    defer{argumentIndex+=1}
    return arguments[argumentIndex]
  }
  mutating func parse()->PocketTest?{
    let value=or()
    guard valid,index==tokens.count,argumentIndex==arguments.count else{return nil}
    return value
  }
  mutating func or()->PocketTest{
    var value=and()
    while accept("OR") || accept("||"){
      let a=value,b=and()
      value={a($0)||b($0)}
    }
    return value
  }
  mutating func and()->PocketTest{
    var value=atom()
    while accept("AND") || accept("&&"){
      let a=value,b=atom()
      value={a($0)&&b($0)}
    }
    return value
  }
  mutating func atom()->PocketTest{
    if accept("NOT"){
      let p=atom()
      return {!p($0)}
    }
    if accept("("){
      let p=or()
      if !accept(")"){valid=false}
      return p
    }
    if accept("TRUEPREDICATE"){return {_ in true}}
    if accept("FALSEPREDICATE"){return {_ in false}}
    let quantifier=accept("ANY") || accept("SOME") ? "any" : accept("ALL") ? "all" : accept("NONE") ? "none" : ""
    let name=take()
    let key=name=="%K" ? (argument() as? String ?? ""):name
    let comparison=take().uppercased()
    let op=String(comparison.prefix(while:{$0 != "["}))
    let insensitive=comparison.contains("[C")
    guard !key.isEmpty,["=","==","!=","<>","<",">","<=",">=","IN","CONTAINS","BEGINSWITH","ENDSWITH"].contains(op) else{
      valid=false
      return {_ in false}
    }
    let literal=take()
    let right:Any?
    if literal.hasPrefix("%"){right=argument()}
    else if literal.first=="'" || literal.first=="\""{right=String(literal.dropFirst().dropLast())}
    else{
      switch literal.uppercased(){
        case "NIL","NULL":right=nil
        case "TRUE","YES":right=true
        case "FALSE","NO":right=false
        default:
          if let number=Double(literal){right=number}
          else{right=nil;valid=false}
      }
    }
    let matches:PocketTest={value in
      if op=="IN"{return (right as? [Any])?.contains(where:{pocketCompare(value,$0)==0})==true}
      // A nil timestamp sorts before dates, but a predicate such as
      // "timestamp < today" must not select an undated draft.
      if op != "=" && op != "==" && op != "!=" && op != "<>" &&
          (pocketScalar(value)==nil || pocketScalar(right)==nil){return false}
      let order:Int
      if let a=value as? String,let b=right as? String{
        let x=insensitive ? a.lowercased():a
        let y=insensitive ? b.lowercased():b
        switch op{
          case "CONTAINS":return x.contains(y)
          case "BEGINSWITH":return x.hasPrefix(y)
          case "ENDSWITH":return x.hasSuffix(y)
          default:order=pocketCompare(x,y)
        }
      }else{order=pocketCompare(value,right)}
      switch op{
        case "=","==":return order==0
        case "!=","<>":return order != 0
        case "<":return order<0
        case ">":return order>0
        case "<=":return order<=0
        case ">=":return order>=0
        default:return false
      }
    }
    let selfKey=key.uppercased()=="SELF"
    if quantifier.isEmpty{
      return {matches(selfKey ? $0:($0 as? NSManagedObject)?.value(forKeyPath:key))}
    }
    let path=key.split(separator:".").map(String.init)
    return {item in
      var value=item
      for (index,part) in path.enumerated(){
        value=(value as? NSManagedObject)?.value(forKey:part)
        if let group=value as? NSSet{
          let suffix=path.dropFirst(index+1).joined(separator:".")
          let match:(NSManagedObject)->Bool={matches(suffix.isEmpty ? $0 : $0.value(forKeyPath:suffix))}
          if quantifier=="all"{return group.allSatisfy(match)}
          return group.contains(where:match) != (quantifier=="none")
        }
      }
      // Old model code can qualify scalar string attributes with ANY.
      return matches(value) != (quantifier=="none")
    }
  }
}
class NSPredicate {
  fileprivate let test:PocketTest?
  fileprivate init(_ test:PocketTest?){self.test=test}
  init(value:Bool){test={_ in value}}
  init(block:@escaping (Any?,[String:Any]?)->Bool){test={block($0,nil)}}
  init(format:String,argumentArray:[Any]?){
    var parser=PocketTestParser(format,argumentArray ?? [])
    test=parser.parse()
  }
  convenience init(format:String,_ arguments:Any...){self.init(format:format,argumentArray:arguments)}
  func evaluate(with object:Any?)->Bool{test?(object) ?? false}
}
final class NSCompoundPredicate:NSPredicate {
  enum LogicalType {case and,or,not}
  let compoundPredicateType:LogicalType
  let subpredicates:[NSPredicate]
  init(type:LogicalType,subpredicates:[NSPredicate]){
    self.compoundPredicateType=type
    self.subpredicates=subpredicates
    let tests=subpredicates.compactMap(\.test)
    guard tests.count==subpredicates.count,type != .not || tests.count==1 else{super.init(nil);return}
    super.init({object in
      switch type{
        case .and:return tests.allSatisfy{$0(object)}
        case .or:return tests.contains{$0(object)}
        case .not:return !tests[0](object)
      }
    })
  }
  convenience init(andPredicateWithSubpredicates a:[NSPredicate]){self.init(type:.and,subpredicates:a)}
  convenience init(orPredicateWithSubpredicates a:[NSPredicate]){self.init(type:.or,subpredicates:a)}
  convenience init(notPredicateWithSubpredicate p:NSPredicate){self.init(type:.not,subpredicates:[p])}
}
extension NSFetchRequestResult where Self:NSManagedObject {
  @_disfavoredOverload static func fetchRequest()->NSFetchRequest<Self>{
    NSFetchRequest<Self>(entityName:Self.entity().name ?? String(describing:Self.self))
  }
}
final class NSFetchRequest<Result>{
  var entityName:String?
  var predicate:NSPredicate?
  var sortDescriptors:[NSSortDescriptor]?
  var fetchLimit=0,fetchOffset=0,fetchBatchSize=0
  var returnsObjectsAsFaults=true
  var includesPendingChanges=true
  var relationshipKeyPathsForPrefetching:[String]?
  init(entityName:String){self.entityName=entityName}
  init(){}
}
enum NSBatchDeleteRequestResultType {case resultTypeStatusOnly,resultTypeObjectIDs,resultTypeCount}
final class NSBatchDeleteRequest {
  var resultType:NSBatchDeleteRequestResultType = .resultTypeStatusOnly
  fileprivate let select:(NSManagedObjectContext)throws->[NSManagedObject]
  init<T>(fetchRequest:NSFetchRequest<T>){
    select = {try $0.fetch(fetchRequest).compactMap{$0 as? NSManagedObject}}
  }
}
struct NSBatchDeleteResult {
  let resultType:NSBatchDeleteRequestResultType
  let result:Any?
}
extension NSManagedObjectContext {
  // Do not accidentally persist unrelated edits on a batch operation.
  // The local store has only one writer and no background coordinator.
  func execute(_ request:NSBatchDeleteRequest)throws->NSBatchDeleteResult {
    guard !hasChanges else{throw PocketStoreError.pendingChanges}
    let matches=try request.select(self)
    for row in matches{delete(row)}
    do{try save()}catch{rollback();throw error}
    let value:Any
    switch request.resultType {
    case .resultTypeStatusOnly:value=true
    case .resultTypeCount:value=matches.count
    case .resultTypeObjectIDs:value=matches.map(\.objectID)
    }
    return NSBatchDeleteResult(resultType:request.resultType,result:value)
  }
  func fetch<T>(_ request:NSFetchRequest<T>)throws->[T]{
    var items=rows(request)
    if let predicate=request.predicate{
      guard let test=predicate.test else{throw PocketStoreError.unsupportedPredicate}
      items=items.filter{test($0)}
    }
    if let descriptors=request.sortDescriptors,!descriptors.isEmpty{
      items.sort {a,b in
        for descriptor in descriptors{
          let order=descriptor.order(a,b)
          if order != 0{return order<0}
        }
        return false
      }
    }
    let start=min(items.count,max(0,request.fetchOffset))
    let count=request.fetchLimit>0 ? min(request.fetchLimit,items.count-start):items.count-start
    return start==0 && count==items.count ? items : Array(items[start..<(start+count)])
  }
  func count<T>(for request:NSFetchRequest<T>)throws->Int{try fetch(request).count}
}
// A snapshot stays stable while a delete closure indexes it. Predicate edits
// survive reconstruction of the enclosing SwiftUI view at the same path.
private final class PocketFetchConfiguration {
  var edited=false
  var predicate:NSPredicate? {didSet{edited=true}}
}
struct FetchedResults<T:NSManagedObject>:RandomAccessCollection {
  fileprivate let rows:[T]
  fileprivate let filterState:PocketFetchConfiguration
  fileprivate let initial:NSPredicate?
  var startIndex:Int{rows.startIndex}
  var endIndex:Int{rows.endIndex}
  subscript(index:Int)->T{rows[index]}
  var nsPredicate:NSPredicate?{
    get{filterState.edited ? filterState.predicate : initial}
    nonmutating set{filterState.predicate=newValue}
  }
}
@propertyWrapper final class FetchRequest<T:NSManagedObject>:SwiftUI.Slot {
  private var context:NSManagedObjectContext?
  private var cache:(UInt64,FetchedResults<T>)?
  private var configuration=PocketFetchConfiguration()
  private var request:NSFetchRequest<T>
  init(fetchRequest:NSFetchRequest<T>,animation:Animation?=nil){request=fetchRequest}
  @_disfavoredOverload convenience init(sortDescriptors:[SortDescriptor<T>],predicate:NSPredicate?=nil,animation:Animation?=nil){
    self.init(sortDescriptors:sortDescriptors.map{NSSortDescriptor($0)},predicate:predicate,animation:animation)
  }
  @_disfavoredOverload convenience init(sortDescriptors:[PocketManagedSort<T>],predicate:NSPredicate?=nil,animation:Animation?=nil){
    self.init(sortDescriptors:sortDescriptors.map{NSSortDescriptor($0)},predicate:predicate,animation:animation)
  }
  convenience init(entity:NSEntityDescription=T.entity(),sortDescriptors:[NSSortDescriptor],predicate:NSPredicate?=nil,animation:Animation?=nil){
    let fetch=NSFetchRequest<T>(entityName:entity.name ?? String(describing:T.self))
    fetch.sortDescriptors=sortDescriptors
    fetch.predicate=predicate
    self.init(fetchRequest:fetch,animation:animation)
  }
  func attach(_ key:UInt64){
    context=SwiftUI.environmentValues.managedObjectContext
    configuration=SwiftUI.retainObject(key){configuration}
    cache=nil
  }
  var wrappedValue:FetchedResults<T>{
    if let cache,cache.0==SwiftUI.renderGeneration{return cache.1}
    let active=context ?? SwiftUI.environmentValues.managedObjectContext
    let initial=request.predicate
    defer{request.predicate=initial}
    if configuration.edited{request.predicate=configuration.predicate}
    let results=FetchedResults(rows:(try? active.fetch(request)) ?? [],filterState:configuration,initial:initial)
    cache=(SwiftUI.renderGeneration,results)
    return results
  }
}
