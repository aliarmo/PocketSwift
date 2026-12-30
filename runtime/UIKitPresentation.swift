private(set) var presentations=[UIViewController]()
private var presentationSequence:UInt64=0

extension UIViewController {
  var presentingViewController:UIViewController?{presentedFrom}
  var presentedViewController:UIViewController?{presentations.first{$0.presentedFrom===self}}
  func present(_ next:UIViewController,animated:Bool,completion:(()->Void)?=nil){
    guard next !== self,presentedViewController==nil,next.presentedFrom==nil,
      !presentations.contains(where:{$0===next}),presentations.count<16 else{return}
    next.presentedFrom=self
    presentationSequence &+= 1
    next.presentationIdentity=presentationSequence
    presentations.append(next)
    next.loadViewIfNeeded()
    next.viewWillAppear(animated)
    next.viewDidLayoutSubviews()
    next.viewDidAppear(animated)
    completion?()
  }
  func dismiss(animated:Bool,completion:(()->Void)?=nil){
    if let first=presentations.firstIndex(where:{$0.presentedFrom===self}) ?? presentations.firstIndex(where:{$0===self}){
      let removed=Array(presentations[first...].reversed())
      presentations.removeSubrange(first...)
      for current in removed {
        current.viewWillDisappear(animated)
        current.presentedFrom=nil
        current.viewDidDisappear(animated)
      }
    }
    completion?()
  }
}
enum UIModalPresentationStyle {case automatic,fullScreen,pageSheet,formSheet,popover,overFullScreen}
struct UIPopoverArrowDirection:OptionSet {
  let rawValue:Int
  static let up=Self(rawValue:1),down=Self(rawValue:2),left=Self(rawValue:4),right=Self(rawValue:8)
  static let any:Self=[.up,.down,.left,.right]
}
final class UIPopoverPresentationController {
  var sourceRect=CGRect.zero
  weak var sourceView:UIView?
  var permittedArrowDirections=UIPopoverArrowDirection.any
}
final class UIAlertAction {
  enum Style {case `default`,cancel,destructive}
  let title:String?
  let style:Style
  var isEnabled=true
  private let handler:((UIAlertAction)->Void)?
  init(title:String?,style:Style,handler:((UIAlertAction)->Void)?=nil){
    self.title=title
    self.style=style
    self.handler=handler
  }
  func perform(){handler?(self)}
}
class UIAlertController:UIViewController{
  enum Style{case actionSheet,alert}
  var title:String?
  var message:String?
  let preferredStyle:Style
  private(set) var actions=[UIAlertAction]()
  private(set) var textFields:[UITextField]?
  var preferredAction:UIAlertAction?
  func addTextField(configurationHandler:((UITextField)->Void)?=nil){
    guard preferredStyle == .alert else{return}
    let field=UITextField()
    configurationHandler?(field)
    if textFields==nil{textFields=[]}
    textFields?.append(field)
  }
  override func viewDidAppear(_ animated:Bool){
    super.viewDidAppear(animated)
    textFields?.first?.becomeFirstResponder()
  }
  override func viewWillDisappear(_ animated:Bool){
    for field in textFields ?? [] where field.isFirstResponder{field.resignFirstResponder()}
    super.viewWillDisappear(animated)
  }
  override init(){preferredStyle = .alert;super.init()}
  init(title:String?,message:String?,preferredStyle:Style){
    self.title=title
    self.message=message
    self.preferredStyle=preferredStyle
    super.init()
  }
  func addAction(_ action:UIAlertAction){actions.append(action)}
}

// The virtual library contains no photos initially. Authorization here
// covers the preview's picker only. Video capture is started separately
// by the user and remains subject to the browser's permission prompt.
enum PHAuthorizationStatus {case notDetermined,restricted,denied,authorized,limited}
enum PHAccessLevel {case addOnly,readWrite}
enum PHPhotoLibrary{
  static func authorizationStatus(for level:PHAccessLevel = .readWrite)->PHAuthorizationStatus{
    level == .readWrite ? .authorized:.denied
  }
  static func requestAuthorization(for level:PHAccessLevel = .readWrite,_ handler:(PHAuthorizationStatus)->Void){
    handler(authorizationStatus(for:level))
  }
}
enum AVAuthorizationStatus {case notDetermined,restricted,denied,authorized}
enum AVMediaType {case video,audio}
final class AVCaptureDevice {
  static func authorizationStatus(for type:AVMediaType)->AVAuthorizationStatus{
    type == .video && cameraAvailable ? .notDetermined:.denied
  }
  static func requestAccess(for type:AVMediaType,completionHandler:(Bool)->Void){
    completionHandler(type == .video && cameraAvailable)
  }
  static func requestAccess(for type:AVMediaType) async->Bool{
    type == .video && cameraAvailable
  }
}
