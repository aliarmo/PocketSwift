#sourceLocation(file:"PocketSwift+Compression.swift",line:1)
struct compression_algorithm:RawRepresentable,Equatable,Sendable {
  let rawValue:UInt32
}
let COMPRESSION_ZLIB=compression_algorithm(rawValue:0x205)
@_extern(wasm,module:"pocket_pdf",name:"inflate")
private func decodeBlocks(_ input:UnsafePointer<UInt8>,_ count:Int,
                          _ output:UnsafeMutablePointer<UInt8>,_ capacity:Int)->Int
func compression_decode_buffer(_ dst:UnsafeMutablePointer<UInt8>,_ capacity:Int,
                               _ src:UnsafePointer<UInt8>,_ count:Int,
                               _ scratch:UnsafeMutableRawPointer?,_ algorithm:compression_algorithm)->Int{
  guard algorithm==COMPRESSION_ZLIB,count>0,capacity>0,count<=16*1024*1024,capacity<=16*1024*1024 else{return 0}
  return decodeBlocks(src,count,dst,capacity)
}
