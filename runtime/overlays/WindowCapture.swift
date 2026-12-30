#sourceLocation(file:"PocketSwift+WindowCapture.swift",line:1)
// Capture requests are limited to this preview's own view hierarchy. No
// access to desktop pixels or system photos is requested from the browser.
struct UIGraphicsImageRendererContext {
  let cgContext:CGContext
  func fill(_ rect:CGRect){cgContext.fill(rect)}
}
private var drawingImage:UIImage?
private var drawingContext:CGContext?
extension UIColor {
  func setFill(){drawingContext?.setFillColor(cgColor)}
}
final class UIGraphicsImageRenderer{
  let size:CGSize
  init(size:CGSize){self.size=size}
  convenience init(bounds:CGRect){self.init(size:bounds.size)}
  func image(actions:(UIGraphicsImageRendererContext)->Void)->UIImage{
    let result=UIImage(token:0,size:size)
    guard let context=CGContext(preview:size) else{return result}
    let previous=drawingImage,prior=drawingContext
    drawingImage=result
    drawingContext=context
    defer{drawingImage=previous;drawingContext=prior}
    actions(.init(cgContext:context))
    if result.containsWindow{return result}
    return context.raster() ?? result
  }
}
extension UIImage{
  func draw(in rect:CGRect){
    drawingContext?.drawBitmapImage(self,in:rect)
  }
}
extension UIView {
  @discardableResult func drawHierarchy(in rect:CGRect,afterScreenUpdates:Bool)->Bool{
    guard self is UIWindow,let drawingImage else{return false}
    drawingImage.containsWindow=true
    return true
  }
}
func UIImageWriteToSavedPhotosAlbum(_ image:UIImage,_ target:AnyObject?,_ selector:Any?,
                                     _ context:UnsafeMutableRawPointer?){
  if image.containsWindow {SwiftUI.requestWindowCapture()}
}
