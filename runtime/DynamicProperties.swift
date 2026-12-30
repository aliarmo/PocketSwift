@_spi(Reflection) import Swift

// Mirrors suffice for the built-in reference slots. A user-defined
// DynamicProperty can be a value type whose mutating update() must write
// back into the view before its body is evaluated. Resolve writable paths
// only for types with these fields, once per worker and concrete type.
private var propertyPlans=[ObjectIdentifier:Any]()
var customDynamicProperties=false
private struct PropertyPlan<Root> {
  typealias Step=(inout Root,UInt64)->Void
  var steps=[Step]()
  mutating func add<Value:DynamicProperty>(_ type:Value.Type,_ field:PartialKeyPath<Root>,_ index:UInt64){
    guard let key=field as? WritableKeyPath<Root,Value> else{return}
    steps.append { root,scope in
      var property=root[keyPath:key]
      if let bound=bindProperties(property,path(scope,index)){property=bound}
      property.update()
      root[keyPath:key]=property
    }
  }
  init(){
    var index:UInt64=0
    _ = _forEachFieldWithKeyPath(of:Root.self){ _,field in
      if let property=type(of:field).valueType as? any DynamicProperty.Type{
        add(property,field,index)
      }
      index+=1
      return true
    }
  }
}
func bindProperties<Root>(_ root:Root,_ scope:UInt64)->Root? {
  var dynamic=false,custom=false
  for (index,field) in Mirror(reflecting:root).children.enumerated(){
    let value=field.value
    if let slot=value as? Slot {
      dynamic=true
      slot.attach(path(scope,UInt64(index)))
    }else if customDynamicProperties && value is any DynamicProperty{custom=true}
  }
  guard custom else{return dynamic ? root : nil}
  let id=ObjectIdentifier(Root.self)
  let plan:PropertyPlan<Root>
  if let cached=propertyPlans[id] as? PropertyPlan<Root>{plan=cached}
  else{plan=PropertyPlan();propertyPlans[id]=plan}
  var value=root
  for step in plan.steps{step(&value,scope)}
  return value
}
