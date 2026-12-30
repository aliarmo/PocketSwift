#sourceLocation(file:"PocketSwift+ImageIO.swift",line:1)
// The image source never resolves a URL. The caller must supply the bytes.
// Decoding and thumbnail resizing use the same bounded worker as UIImage.
let kCGImageSourceShouldCache="ShouldCache"
let kCGImageSourceShouldCacheImmediately="ShouldCacheImmediately"
let kCGImageSourceCreateThumbnailFromImageAlways="CreateThumbnailFromImageAlways"
let kCGImageSourceCreateThumbnailWithTransform="CreateThumbnailWithTransform"
let kCGImageSourceCreateThumbnailFromImageIfAbsent="CreateThumbnailFromImageIfAbsent"
let kCGImageSourceThumbnailMaxPixelSize="ThumbnailMaxPixelSize"
let kCGImagePropertyPixelWidth="PixelWidth",kCGImagePropertyPixelHeight="PixelHeight"
struct CGImageSource {
  let data:Data
  let type:UTType
}
func CGImageSourceCreateWithData(_ data:CFData,_ options:CFDictionary?)->CGImageSource? {
  guard data.count>=12,data.count<=32*1024*1024 else{return nil}
  let type:UTType
  if data.starts(with:[137,80,78,71,13,10,26,10]){type = .png}
  else if data.starts(with:[255,216,255]){type = .jpeg}
  else if data.starts(with:"GIF87a".utf8)||data.starts(with:"GIF89a".utf8){type = .gif}
  else if data.starts(with:"RIFF".utf8)&&data.dropFirst(8).starts(with:"WEBP".utf8){type = .webP}
  else if data.dropFirst(4).starts(with:"ftypheic".utf8){type = .heic}
  else{return nil}
  return CGImageSource(data:data,type:type)
}
func CGImageSourceGetType(_ source:CGImageSource)->CFString?{source.type.identifier}
func CGImageSourceCopyPropertiesAtIndex(_ source:CGImageSource,_ index:Int,_ options:CFDictionary?)->CFDictionary?{
  guard index==0,let image=UIImage(data:source.data) else{return nil}
  return [kCGImagePropertyPixelWidth:Int(image.size.width),kCGImagePropertyPixelHeight:Int(image.size.height)]
}
func CGImageSourceCreateThumbnailAtIndex(_ source:CGImageSource,_ index:Int,_ options:CFDictionary?)->CGImage?{
  guard index==0,var image=UIImage(data:source.data) else{return nil}
  let n=options?[kCGImageSourceThumbnailMaxPixelSize]
  let limit=(n as? NSNumber)?.doubleValue ?? 16384
  guard limit.isFinite,limit>=1 else{return nil}
  if max(image.size.width,image.size.height)>limit{
    guard let bytes=image.encoded(-1,maxDimension:Int32(min(16384,limit))),
          let resized=UIImage(data:bytes) else{return nil}
    image=resized
  }
  let result=CGImage(Image(uiImage:image),proposal:ProposedViewSize(image.size),scale:1)
  result?.bitmap=image
  return result
}
func CGImageSourceCreateImageAtIndex(_ source:CGImageSource,_ index:Int,_ options:CFDictionary?)->CGImage?{
  CGImageSourceCreateThumbnailAtIndex(source,index,nil)
}
enum CGImageAlphaInfo:UInt32 {case none,premultipliedLast,premultipliedFirst,last,first,noneSkipLast,noneSkipFirst,alphaOnly}
extension CGImage{
  var alphaInfo:CGImageAlphaInfo{
    if let bytes=bitmap?.imageSource,bytes.starts(with:[255,216]){return .none}
    return .premultipliedLast
  }
}
extension UIImage{
  typealias Orientation=Image.Orientation
  convenience init(cgImage:CGImage,scale:CGFloat,orientation:Orientation){
    self.init(cgImage:cgImage,scale:scale)
  }
}
