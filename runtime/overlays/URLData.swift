#sourceLocation(file:"PocketSwift+URLData.swift",line:1)
// Blocking Foundation reads can only consume the same capped, opt-in GET
// responses as URLSession. Local files stay on Foundation's WASI paths.
@_extern(wasm,module:"pocket_url",name:"read")
private func pocketURLRead(_ address:UnsafePointer<UInt8>,_ bytes:Int32) -> Int32
@_extern(wasm,module:"pocket_url",name:"copy")
private func pocketURLCopy(_ address:UnsafeMutablePointer<UInt8>,_ bytes:Int32) -> Int32
extension Data {
  init(pocketContentsOf url:URL,options:Data.ReadingOptions = []) throws {
    guard !url.isFileURL else {
      try self.init(contentsOf:url,options:options)
      return
    }
    let scheme=url.scheme?.lowercased()
    guard (scheme=="https" || scheme=="http"),url.user==nil,url.password==nil,
          let host=url.host,!host.isEmpty,url.absoluteString.utf8.count<=8192 else {
      throw CocoaError(.fileReadUnsupportedScheme)
    }
    let address=Array(url.absoluteString.utf8)
    let length=address.withUnsafeBufferPointer { pocketURLRead($0.baseAddress!,Int32($0.count)) }
    guard length>=0 && length<=2097152 else {throw CocoaError(.fileReadUnknown)}
    var result=Data(count:Int(length))
    if length>0 {
      let written=result.withUnsafeMutableBytes { (bytes:UnsafeMutableRawBufferPointer)->Int32 in
        pocketURLCopy(bytes.bindMemory(to:UInt8.self).baseAddress!,length)
      }
      guard written==length else {throw CocoaError(.fileReadUnknown)}
    }
    self=result
  }
}
