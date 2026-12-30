#sourceLocation(file:"PocketSwift+Bitmap.swift",line:1)
import struct FoundationEssentials.Data

@_extern(wasm,module:"pocket_photo",name:"beginBitmap")
private func beginBitmap(_ width:Int32,_ height:Int32)
@_extern(wasm,module:"pocket_photo",name:"fillBitmap")
private func fillBitmap(_ x:Double,_ y:Double,_ width:Double,_ height:Double,
                        _ red:Double,_ green:Double,_ blue:Double,_ opacity:Double)
@_extern(wasm,module:"pocket_photo",name:"drawBitmap")
private func drawBitmap(_ key:Int32,_ ptr:UnsafeRawPointer?,_ size:Int32,
                        _ x:Double,_ y:Double,_ width:Double,_ height:Double)
@_extern(wasm,module:"pocket_photo",name:"finishBitmap")
private func finishBitmap()->Int32
@_extern(wasm,module:"pocket_photo",name:"copyEncoded")
private func copyBitmap(_ ptr:UnsafeMutableRawPointer?,_ size:Int32)->Int32

struct CGColorSpace {}
func CGColorSpaceCreateDeviceRGB()->CGColorSpace{CGColorSpace()}

// Keep operations on the Swift side until makeImage(). JSPI crosses the
// worker boundary once for the entire raster, including asynchronous decoding.
final class CGContext {
  private enum Operation {
    case fill(CGRect,CGColor)
    case image(CGRect,UIImage)
  }
  private var operations=[Operation]()
  private let uiCoordinates:Bool
  private var color=CGColor(red:0,green:0,blue:0,alpha:1)
  let width:Int,height:Int
  init?(data:UnsafeMutableRawPointer?,width:Int,height:Int,bitsPerComponent:Int,
        bytesPerRow:Int,space:CGColorSpace,bitmapInfo:UInt32){
    guard data==nil,bitsPerComponent==8,width>0,height>0,width<=16384,height<=16384,
          width*height<=16*1024*1024,bytesPerRow==0||bytesPerRow>=width*4,
          CGImageAlphaInfo(rawValue:bitmapInfo&31) != nil else{return nil}
    self.width=width
    self.height=height
    uiCoordinates=false
  }
  init?(preview size:CGSize){
    guard size.width>0,size.height>0,size.width<=16384,size.height<=16384,
          size.width*size.height<=16*1024*1024 else{return nil}
    width=Int(size.width.rounded(.up))
    height=Int(size.height.rounded(.up))
    uiCoordinates=true
  }
  private func canvasRect(_ rect:CGRect)->CGRect{
    if uiCoordinates{return rect}
    return CGRect(x:rect.minX,y:Double(height)-rect.maxY,width:rect.width,height:rect.height)
  }
  func setFillColor(_ color:CGColor){self.color=color}
  func fill(_ rect:CGRect){
    if operations.count<4096 {operations.append(.fill(canvasRect(rect),color))}
  }
  func draw(_ image:CGImage,in rect:CGRect){
    if let bitmap=image.bitmap{drawBitmapImage(bitmap,in:rect)}
  }
  func drawBitmapImage(_ image:UIImage,in rect:CGRect){
    if operations.count<4096{operations.append(.image(canvasRect(rect),image))}
  }
  func makeImage()->CGImage?{raster()?.cgImage}
  func raster()->UIImage?{
    beginBitmap(Int32(width),Int32(height))
    for op in operations{
      switch op{
      case .fill(let r,let c):
        fillBitmap(r.minX,r.minY,r.width,r.height,c.red,c.green,c.blue,c.alpha)
      case .image(let r,let image):
        if let data=image.imageSource {
          data.withUnsafeBytes { b in
            drawBitmap(Int32(image.token),b.baseAddress,Int32(b.count),r.minX,r.minY,r.width,r.height)
          }
        }else{drawBitmap(Int32(image.token),nil,0,r.minX,r.minY,r.width,r.height)}
      }
    }
    let size=finishBitmap()
    guard size>0,size<=32*1024*1024 else{return nil}
    var bytes=Data(count:Int(size))
    let copied=bytes.withUnsafeMutableBytes{ b in copyBitmap(b.baseAddress,size) }
    return copied==size ? UIImage(data:bytes):nil
  }
}

extension CGImage {
  func cropping(to rect:CGRect)->CGImage?{
    let x=max(0,rect.minX.rounded(.down)),y=max(0,rect.minY.rounded(.down))
    let w=min(Double(width),rect.maxX.rounded(.up))-x
    let h=min(Double(height),rect.maxY.rounded(.up))-y
    guard let bitmap,w>0,h>0 else{return nil}
    if x==0,y==0,w==Double(width),h==Double(height){return self}
    guard let context=CGContext(preview:CGSize(width:w,height:h)) else{return nil}
    context.drawBitmapImage(bitmap,in:CGRect(x:-x,y:-y,width:width,height:height))
    return context.makeImage()
  }
}
extension UIImage {
  convenience init?(contentsOfFile path:String){
    guard let data=try? Data(contentsOf:URL(fileURLWithPath:path)) else{return nil}
    self.init(data:data)
  }
}
#sourceLocation()
