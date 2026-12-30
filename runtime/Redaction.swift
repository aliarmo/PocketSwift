struct RedactionReasons:OptionSet {
  let rawValue:Int
  static let placeholder=Self(rawValue:1)
  static let privacy=Self(rawValue:2)
  static let invalidated=Self(rawValue:4)
}

private struct RedactionScope:Primitive {
  let reasons:RedactionReasons?
  let view:any View
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=environmentValues.redactionReasons
    environmentValues.redactionReasons=reasons.map{previous.union($0)} ?? []
    defer{environmentValues.redactionReasons=previous}
    view.emit(parent,path(key,0x9f34))
  }
}
extension View{
  func redacted(reason:RedactionReasons)->some View{RedactionScope(reasons:reason,view:self)}
  func unredacted()->some View{RedactionScope(reasons:nil,view:self)}
}
