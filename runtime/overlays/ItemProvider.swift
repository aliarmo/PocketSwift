#sourceLocation(file:"PocketSwift+ItemProvider.swift",line:1)
// The item remains in Swift for the lifetime of an in-preview drag. No
// clipboard, operating-system drag session or browser file access is used.
class NSItemProvider{
  let object:Any?
  var suggestedName:String?
  init(object:Any?=nil){self.object=object}
  func hasItemConformingToTypeIdentifier(_ id:String)->Bool{
    if id==UTType.data.identifier{return object != nil}
    if id==UTType.text.identifier || id==UTType.plainText.identifier{return object is String}
    if id==UTType.json.identifier{return object is Data}
    if id=="public.url"{return object is URL}
    return false
  }
  func canLoadObject<T>(ofClass:T.Type)->Bool{object is T}
  func loadObject<T>(ofClass:T.Type,completionHandler:@escaping(T?,Error?)->Void){
    DispatchQueue.main.async{[object] in
      if let object=object as? T{completionHandler(object,nil)}
      else{completionHandler(nil,CocoaError(.fileReadUnknown))}
    }
  }
}
