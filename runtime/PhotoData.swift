import FoundationEssentials

// Imports are linked only when the application uses this API. Files are
// scoped to the active Worker. An item cannot resolve a path on the host.
@_extern(wasm, module: "pocket_photo", name: "read")
private func readSelected(_ token: Int32, _ destination: UnsafeMutableRawPointer?, _ size: Int32)
  -> Int32
@_extern(wasm, module: "pocket_photo", name: "image")
private func publishImage(_ bytes: UnsafeRawPointer, _ size: Int32) -> Int32
@_extern(wasm, module: "pocket_photo", name:"encode")
private func encodeImage(_ key:Int32,_ bytes:UnsafeRawPointer?,_ length:Int32,_ quality:Double,_ maxDimension:Int32)->Int32
@_extern(wasm, module: "pocket_photo", name:"copyEncoded")
private func copyImage(_ bytes:UnsafeMutableRawPointer?,_ length:Int32)->Int32

// Reuse the decoded thumbnail for the common Picker -> Data -> UIImage
// round trip. Cache only one value, without an extra copy of Data's storage.
private var recent: (data: Data, token: Int, size: CGSize)?
private func imageInfo(_ data: Data) -> (Int, CGSize)? {
  if let known = recent, known.data == data { return (known.token, known.size) }
  guard data.count <= 32 * 1024 * 1024 else { return nil }
  let info = data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> (Int, CGSize)? in
    let b = raw.bindMemory(to: UInt8.self)
    guard b.count >= 12, let address = raw.baseAddress else { return nil }
    func pair(_ i: Int) -> Int { Int(b[i]) << 8 | Int(b[i + 1]) }
    func uint32(_ i: Int) -> Int { pair(i) << 16 | pair(i + 2) }
    var w = 0
    var h = 0
    if b.count >= 24 && uint32(0) == Int(bitPattern: UInt(0x8950_4e47)) && uint32(12) == 0x4948_4452
    {
      w = uint32(16)
      h = uint32(20)
    } else if pair(0) == 0xffd8 {
      var offset = 2
      while offset + 8 < b.count && b[offset] == 255 {
        let marker = b[offset + 1]
        if marker == 0xff {
          offset += 1
          continue
        }
        if (0xc0...0xc3).contains(marker) || (0xc5...0xc7).contains(marker)
          || (0xc9...0xcb).contains(marker) || (0xcd...0xcf).contains(marker)
        {
          h = pair(offset + 5)
          w = pair(offset + 7)
          break
        }
        if marker == 0xda || marker == 0xd9 { break }
        let length = pair(offset + 2)
        if length < 2 { return nil }
        offset += length + 2
      }
    } else if pair(0) == 0x4749 && b[2] == 70 {
      w = Int(b[6]) | Int(b[7]) << 8
      h = Int(b[8]) | Int(b[9]) << 8
    }
    guard w > 0 && h > 0 && w <= 32768 && h <= 32768 && w <= 64_000_000 / h else { return nil }
    let key = publishImage(address, Int32(b.count))
    guard key != 0 else { return nil }
    return (Int(key), CGSize(width: Double(w), height: Double(h)))
  }
  if let info { recent = (data, info.0, info.1) }
  return info
}

extension UIImage {
  convenience init?(data: Data, scale: CGFloat = 1) {
    guard let (key, size) = imageInfo(data), scale > 0 else { return nil }
    self.init(token: key, size: CGSize(width: size.width / scale, height: size.height / scale))
    imageSource=data
    // Keep a separate backing bitmap to avoid UIImage -> CGImage -> UIImage
    // ownership cycles. Pixel dimensions are independent of display scale.
    let backing=UIImage(token:key,size:size)
    backing.imageSource=data
    cgImage=CGImage(Image(uiImage:backing),proposal:ProposedViewSize(size),scale:1)
    cgImage?.bitmap=backing
  }
  // Read only an explicitly selected file or bytes already supplied by the
  // Swift app. Quality -1 requests PNG, all other values request JPEG.
  func encoded(_ quality:Double,maxDimension:Int32=0)->Data?{
    guard token != 0,quality.isFinite else{return nil}
    let length:Int32
    if let imageSource{
      length=imageSource.withUnsafeBytes{ buffer in
        encodeImage(Int32(token),buffer.baseAddress,Int32(buffer.count),quality,maxDimension)
      }
    }else{length=encodeImage(Int32(token),nil,0,quality,maxDimension)}
    guard length>0,length<=32*1024*1024 else{return nil}
    var bytes=Data(count:Int(length))
    let copied=bytes.withUnsafeMutableBytes{buffer in copyImage(buffer.baseAddress,length)}
    return copied==length ? bytes:nil
  }
  func jpegData(compressionQuality:CGFloat)->Data?{
    encoded(min(1,max(0,compressionQuality)))
  }
  func pngData()->Data?{encoded(-1)}
}
enum PhotoTransferError: Error { case unavailable }
extension PhotosPickerItem {
  func loadTransferable(type: Data.Type) async throws -> Data? {
    try Task.checkCancellation()
    guard let name = itemIdentifier, let key = Int32(name), key > 0 else { return nil }
    if let known = recent, known.token == Int(key) { return known.data }
    let size = readSelected(key, nil, 0)
    guard size > 0 && size <= 32 * 1024 * 1024 else { throw PhotoTransferError.unavailable }
    var bytes = Data(count: Int(size))
    let count = bytes.withUnsafeMutableBytes { buffer in readSelected(key, buffer.baseAddress, size)
    }
    guard count == size else { throw PhotoTransferError.unavailable }
    try Task.checkCancellation()
    recent = (bytes, Int(key), CGSize(width: width, height: height))
    return bytes
  }
}
