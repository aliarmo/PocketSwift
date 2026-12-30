#sourceLocation(file:"PocketSwift+Digest.swift",line:1)
import Foundation
// Synchronous fixed-size digest used by apps that derive stable model IDs.
// The worker uses the same local library online and in standalone exports.
@_extern(wasm,module:"pocket_digest",name:"sha256")
private func previewDigest(_ input:UnsafePointer<UInt8>?,_ bytes:Int32,_ output:UnsafeMutablePointer<UInt8>)
@_extern(wasm,module:"pocket_digest",name:"create")
private func newDigest(_ source:Int32)->Int32
@_extern(wasm,module:"pocket_digest",name:"release")
private func releaseDigest(_ handle:Int32)
@_extern(wasm,module:"pocket_digest",name:"update")
private func updateDigest(_ handle:Int32,_ input:UnsafeRawPointer?,_ count:Int32)
@_extern(wasm,module:"pocket_digest",name:"finalize")
private func finishDigest(_ handle:Int32,_ output:UnsafeMutablePointer<UInt8>)
@_extern(wasm,module:"pocket_digest",name:"sha1")
private func legacyDigest(_ input:UnsafeRawPointer?,_ count:Int32,_ output:UnsafeMutablePointer<UInt8>)
@_extern(wasm,module:"pocket_digest",name:"hmac256")
private func previewMAC(_ input:UnsafePointer<UInt8>?,_ bytes:Int32,_ key:UnsafePointer<UInt8>?,_ length:Int32,
                        _ output:UnsafeMutablePointer<UInt8>)
struct SymmetricKey:Sendable{
  fileprivate let bytes:Data
  init<D:ContiguousBytes>(data:D){bytes=data.withUnsafeBytes{Data($0)}}
  var bitCount:Int{bytes.count*8}
}
struct HMAC<Hash>{}
extension HMAC where Hash==SHA256 {
  static func authenticationCode<D:DataProtocol>(for data:D,using key:SymmetricKey)->SHA256.Digest{
    let input=Data(data)
    return input.withUnsafeBytes { bytes in
      key.bytes.withUnsafeBytes { raw in
        let result=[UInt8](unsafeUninitializedCapacity:32){buffer,count in
          previewMAC(bytes.baseAddress?.assumingMemoryBound(to:UInt8.self),Int32(bytes.count),
                     raw.baseAddress?.assumingMemoryBound(to:UInt8.self),Int32(raw.count),buffer.baseAddress!)
          count=32
        }
        return SHA256.Digest(storage:result)
      }
    }
  }
}
struct SHA256 {
  // Keep large files out of the worker heap. Copies of the Swift value
  // share the incremental state until one of them receives another block.
  private final class Context {
    let handle:Int32
    init(copying other:Int32=0){handle=newDigest(other)}
    deinit {releaseDigest(handle)}
  }
  private var context=Context()
  static let blockByteCount=64
  mutating func update(bufferPointer bytes:UnsafeRawBufferPointer){
    guard !bytes.isEmpty else{return}
    if !isKnownUniquelyReferenced(&context) {context=Context(copying:context.handle)}
    updateDigest(context.handle,bytes.baseAddress,Int32(bytes.count))
  }
  mutating func update<D:DataProtocol>(data:D){
    for region in data.regions {
      region.withUnsafeBytes {update(bufferPointer:$0)}
    }
  }
  func finalize()->Digest{
    let result=[UInt8](unsafeUninitializedCapacity:32){buffer,count in
      finishDigest(context.handle,buffer.baseAddress!)
      count=32
    }
    return Digest(storage:result)
  }
  struct Digest:RandomAccessCollection,Hashable,Sendable {
    static let byteCount=32
    fileprivate let storage:[UInt8]
    var startIndex:Int {0}
    var endIndex:Int {storage.count}
    subscript(index:Int)->UInt8 {storage[index]}
  }
  static func hash<D:DataProtocol>(data:D)->Digest {
    let input=Data(data)
    return input.withUnsafeBytes { bytes in
      let result=[UInt8](unsafeUninitializedCapacity:32){buffer,count in
        previewDigest(bytes.baseAddress?.assumingMemoryBound(to:UInt8.self),Int32(bytes.count),buffer.baseAddress!)
        count=32
      }
      return Digest(storage:result)
    }
  }
}
// Compatibility with deterministic identifiers in existing document formats.
enum Insecure {
  enum SHA1 {
    typealias Digest=[UInt8]
    static func hash<D:DataProtocol>(data:D)->Digest {
      Data(data).withUnsafeBytes { (bytes:UnsafeRawBufferPointer) in
        [UInt8](unsafeUninitializedCapacity:20){buffer,count in
          legacyDigest(bytes.baseAddress,Int32(bytes.count),buffer.baseAddress!)
          count=20
        }
      }
    }
  }
}
