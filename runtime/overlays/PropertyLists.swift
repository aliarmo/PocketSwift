#sourceLocation(file:"PocketSwift+PropertyLists.swift",line:1)
// Only the worker's virtual file system is available to this Foundation.
private func readPropertyList<T>(_ url:URL)->T? {
  guard url.isFileURL,let bytes=try? Data(contentsOf:url),bytes.count<=2*1024*1024 else{return nil}
  return (try? PropertyListSerialization.propertyList(from:bytes,options:[],format:nil)) as? T
}
extension NSArray {
  convenience init?(contentsOf url:URL){
    guard let array:[Any]=readPropertyList(url) else{return nil}
    self.init(array:array)
  }
  convenience init?(contentsOfFile path:String){self.init(contentsOf:URL(fileURLWithPath:path))}
}
extension NSDictionary {
  convenience init?(contentsOf url:URL){
    guard let dictionary:[AnyHashable:Any]=readPropertyList(url) else{return nil}
    self.init(dictionary:dictionary)
  }
  convenience init?(contentsOfFile path:String){self.init(contentsOf:URL(fileURLWithPath:path))}
}
#sourceLocation()
