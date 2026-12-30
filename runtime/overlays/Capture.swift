#sourceLocation(file:"PocketSwift+Capture.swift",line:1)
// The sandbox offers an explicit photo picker. It never publishes a
// physical device, camera stream or authorization to an imported app.
private enum CameraError:LocalizedError {
  case noDevice
  var errorDescription:String?{"No camera is attached to this preview."}
}
extension AVCaptureDevice {
  enum Position{case unspecified,front,back}
  enum DeviceType{case builtInWideAngleCamera,builtInDualCamera,builtInUltraWideCamera,builtInTrueDepthCamera}
  enum FocusMode{case locked,autoFocus,continuousAutoFocus}
  enum ExposureMode{case locked,autoExpose,continuousAutoExposure,custom}
  enum TorchMode{case on,off,auto}
  static func `default`(_ type:DeviceType,for media:AVMediaType?,position:Position)->AVCaptureDevice?{nil}
  static func `default`(for media:AVMediaType)->AVCaptureDevice?{nil}
  var hasTorch:Bool{false}
  var isTorchAvailable:Bool{false}
  var isTorchActive:Bool{false}
  var torchMode:TorchMode{get{.off}set{}}
  var focusMode:FocusMode{get{.locked}set{}}
  var exposureMode:ExposureMode{get{.locked}set{}}
  var isFocusPointOfInterestSupported:Bool{false}
  var isExposurePointOfInterestSupported:Bool{false}
  var focusPointOfInterest:CGPoint{get{.zero}set{}}
  var exposurePointOfInterest:CGPoint{get{.zero}set{}}
  func isTorchModeSupported(_ mode:TorchMode)->Bool{false}
  func isFocusModeSupported(_ mode:FocusMode)->Bool{false}
  func isExposureModeSupported(_ mode:ExposureMode)->Bool{false}
  func lockForConfiguration()throws{throw CameraError.noDevice}
  func unlockForConfiguration(){}
}
class AVCaptureInput{}
final class AVCaptureDeviceInput:AVCaptureInput {
  let device:AVCaptureDevice
  init(device:AVCaptureDevice)throws{self.device=device;throw CameraError.noDevice}
}
final class AVCaptureConnection {
  var videoRotationAngle:CGFloat=0
  func isVideoRotationAngleSupported(_ angle:CGFloat)->Bool{false}
}
class AVCaptureOutput{
  func connection(with type:AVMediaType)->AVCaptureConnection?{nil}
}
final class AVCaptureSession:@unchecked Sendable {
  enum Preset {case photo,high,medium,low,hd1280x720,hd1920x1080,hd4K3840x2160}
  var sessionPreset:Preset = .high
  private(set) var outputs=[AVCaptureOutput]()
  var inputs:[AVCaptureInput]{[]}
  var isRunning:Bool{false}
  func beginConfiguration(){}
  func commitConfiguration(){}
  func canAddInput(_ input:AVCaptureInput)->Bool{false}
  func addInput(_ input:AVCaptureInput){}
  func removeInput(_ input:AVCaptureInput){}
  func canAddOutput(_ output:AVCaptureOutput)->Bool{!outputs.contains(where:{$0===output})}
  func addOutput(_ output:AVCaptureOutput){if canAddOutput(output){outputs.append(output)}}
  func removeOutput(_ output:AVCaptureOutput){outputs.removeAll{$0===output}}
  func startRunning(){}
  func stopRunning(){}
}
final class AVCapturePhotoSettings {
  private static var sequence:Int64=0
  let uniqueID:Int64
  init(){Self.sequence &+= 1;uniqueID=Self.sequence}
}
struct AVCaptureResolvedPhotoSettings{let uniqueID:Int64}
final class AVCapturePhoto {
  let resolvedSettings:AVCaptureResolvedPhotoSettings
  fileprivate init(id:Int64){resolvedSettings = .init(uniqueID:id)}
  func fileDataRepresentation()->Data?{nil}
}
protocol AVCapturePhotoCaptureDelegate:AnyObject {
  func photoOutput(_ output:AVCapturePhotoOutput,didFinishProcessingPhoto photo:AVCapturePhoto,error:Error?)
}
final class AVCapturePhotoOutput:AVCaptureOutput {
  func capturePhoto(with settings:AVCapturePhotoSettings,delegate:any AVCapturePhotoCaptureDelegate){
    SwiftUI.DispatchQueue.main.async{[self] in
      delegate.photoOutput(self,didFinishProcessingPhoto:AVCapturePhoto(id:settings.uniqueID),error:CameraError.noDevice)
    }
  }
}
enum AVLayerVideoGravity{case resize,resizeAspect,resizeAspectFill}
final class AVCaptureVideoPreviewLayer:CALayer {
  var session:AVCaptureSession?
  var videoGravity:AVLayerVideoGravity = .resizeAspect
  convenience init(session:AVCaptureSession){self.init();self.session=session}
  func captureDevicePointConverted(fromLayerPoint point:CGPoint)->CGPoint{
    guard frame.width>0,frame.height>0 else{return .zero}
    return CGPoint(x:min(1,max(0,point.x/frame.width)),y:min(1,max(0,point.y/frame.height)))
  }
}
func AVMakeRect(aspectRatio ratio:CGSize,insideRect bounds:CGRect)->CGRect{
  guard ratio.width>0,ratio.height>0,bounds.width>0,bounds.height>0 else{return .zero}
  let factor=min(bounds.width/ratio.width,bounds.height/ratio.height)
  let w=ratio.width*factor,h=ratio.height*factor
  return CGRect(x:bounds.midX-w/2,y:bounds.midY-h/2,width:w,height:h)
}

final class UITapGestureRecognizer {
  private(set) weak var view:UIView?
  private let callback:(UITapGestureRecognizer)->Void
  private var point=CGPoint.zero
  var numberOfTapsRequired=1
  var isEnabled=true
  init<T:AnyObject>(target:T,action:@escaping(T)->(UITapGestureRecognizer)->Void){
    callback={ [weak target] recognizer in if let target{action(target)(recognizer)} }
  }
  func location(in view:UIView?)->CGPoint{point}
  fileprivate func attach(to view:UIView){
    self.view=view
    view.previewTaps.append{[self,weak view] point in
      guard let view,isEnabled,self.view===view else{return}
      self.point=point
      if view.layer is AVCaptureVideoPreviewLayer{view.layer.frame=view.bounds}
      callback(self)
    }
  }
}
extension UIView{
  func addGestureRecognizer(_ recognizer:UITapGestureRecognizer){recognizer.attach(to:self)}
}
#sourceLocation()
