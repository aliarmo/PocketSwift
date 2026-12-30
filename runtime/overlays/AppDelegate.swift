#sourceLocation(file:"PocketSwift+AppDelegate.swift",line:1)
// Drive a single hosting window inside the preview. No Objective-C runtime,
// main run loop, scene manifest, storyboard or system process is started.
extension SwiftUI.UIResponder {
  static let keyboardWillShowNotification=Notification.Name("UIKeyboardWillShowNotification")
  static let keyboardWillHideNotification=Notification.Name("UIKeyboardWillHideNotification")
  static let keyboardFrameEndUserInfoKey="UIKeyboardFrameEndUserInfoKey"
  static let keyboardDidShowNotification=Notification.Name("UIKeyboardDidShowNotification")
  static let keyboardDidHideNotification=Notification.Name("UIKeyboardDidHideNotification")
}
struct UIEvent {}
final class UIOpenURLContext:Hashable{
  let url:URL
  init(url:URL){self.url=url}
  static func ==(a:UIOpenURLContext,b:UIOpenURLContext)->Bool{a===b}
  func hash(into hasher:inout Hasher){hasher.combine(ObjectIdentifier(self))}
}
final class UITouch:Hashable {
  static func ==(lhs:UITouch,rhs:UITouch)->Bool{lhs===rhs}
  func hash(into hasher:inout Hasher){hasher.combine(ObjectIdentifier(self))}
}
protocol UIGestureRecognizerDelegate:AnyObject {
  func gestureRecognizer(_ gestureRecognizer:UIGestureRecognizer,shouldRecognizeSimultaneouslyWith otherGestureRecognizer:UIGestureRecognizer)->Bool
}
extension UIGestureRecognizerDelegate {
  func gestureRecognizer(_ gestureRecognizer:UIGestureRecognizer,shouldRecognizeSimultaneouslyWith otherGestureRecognizer:UIGestureRecognizer)->Bool{false}
}
class UIGestureRecognizer:SwiftUI.NSObject{
  enum State{case possible,began,changed,ended,cancelled,failed}
  weak var delegate:UIGestureRecognizerDelegate?
  var requiresExclusiveTouchType=true
  var cancelsTouchesInView=true
  private weak var target:UIView?
  private let action:(UIView)->(Bool)->Bool
  var state=State.possible{
    didSet{if state == .began,let target{_=action(target)(true)}}
  }
  init(target:UIView?,action:@escaping(UIView)->(Bool)->Bool){
    self.target=target;self.action=action
  }
  func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent){state = .began}
  func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent?){state = .ended}
  func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent){state = .cancelled}
}
extension UIApplication {
  var windows:[UIWindow]{[keyWindow].compactMap{$0}}
  struct LaunchOptionsKey:RawRepresentable,Hashable {let rawValue:String}
  var keyWindow:UIWindow? { UIWindow.key ?? UIWindow.previewWindow }
  var connectedScenes:[UIScene]{
    [keyWindow?.windowScene ?? UIWindowScene.preview]
  }
}
class UIScene:SwiftUI.NSObject {
  let session=UISceneSession()
  weak var delegate:(any UIWindowSceneDelegate)?
  enum ActivationState {case unattached,foregroundActive,foregroundInactive,background}
  var activationState:ActivationState{
    switch environmentValues.scenePhase{
    case .background:return .background
    case .inactive:return .foregroundInactive
    case .active:return .foregroundActive
    }
  }
  struct ConnectionOptions{}
}
final class UIWindowScene:UIScene{
  fileprivate static let preview=UIWindowScene()
  var windows:[UIWindow]{
    let window=UIWindow.key ?? UIWindow.previewWindow
    return (window.windowScene ?? Self.preview)===self ? [window] : []
  }
}
final class UISceneSession:Hashable {
  enum Role {case windowApplication}
  let role:Role = .windowApplication
  static func ==(lhs:UISceneSession,rhs:UISceneSession)->Bool{lhs===rhs}
  func hash(into hasher:inout Hasher){hasher.combine(ObjectIdentifier(self))}
}
struct UISceneSessionActivationRequest{
  let session:UISceneSession?
  var userActivity:NSUserActivity?
  init(session:UISceneSession?=nil){self.session=session}
}
extension UIApplication {
  func activateSceneSession(for request:UISceneSessionActivationRequest,
                            errorHandler:((Swift.Error)->Void)?=nil){
    guard let url=request.userActivity?.userInfo?["documentURL"] as? URL,
          let activate=SwiftUI.previewDocumentAction else{
      errorHandler?(CocoaError(.featureUnsupported));return
    }
    do{try activate(url)}catch{errorHandler?(error)}
  }
}
final class UISceneConfiguration {
  let name:String?
  let role:UISceneSession.Role
  var delegateClass:AnyClass?
  init(name:String?,sessionRole:UISceneSession.Role){self.name=name;role=sessionRole}
}
final class UIWindow:UIView {
  struct Level:RawRepresentable,Equatable {
    let rawValue:CGFloat
    static let normal=Self(rawValue:0),statusBar=Self(rawValue:1000),alert=Self(rawValue:2000)
  }
  var windowLevel=Level.normal
  let screen=UIScreen.main
  fileprivate static let previewWindow:UIWindow={
    let window=UIWindow(frame:UIScreen.main.bounds)
    window.windowScene=UIWindowScene.preview
    window.rootViewController=UIViewController()
    return window
  }()
  private var gestures:[UIGestureRecognizer]=[]
  func addGestureRecognizer(_ gesture:UIGestureRecognizer){
    if !gestures.contains(where:{$0===gesture}){gestures.append(gesture)}
  }
  func removeGestureRecognizer(_ gesture:UIGestureRecognizer){
    gestures.removeAll{$0===gesture}
  }
  func host(_ view:PocketElement)->PocketElement{
    PocketElement(.effect,"hostWindow "+(gestures.isEmpty ? "0":"1"),view){ [weak self] event in
      if event.phase==22{
        let touches:Set<UITouch>=[UITouch()]
        for recognizer in self?.gestures ?? []{
          recognizer.touchesBegan(touches,with:UIEvent())
          recognizer.touchesEnded(touches,with:UIEvent())
        }
      }
    }
  }
  static var key:UIWindow?
  var isKeyWindow:Bool { (Self.key ?? Self.previewWindow) === self }
  var overrideUserInterfaceStyle:UIUserInterfaceStyle = .unspecified{
    didSet{if isKeyWindow {SwiftUI.windowStyleOverride=overrideUserInterfaceStyle}}
  }
  var rootViewController:UIViewController?
  var windowScene:UIWindowScene?
  override init(frame:CGRect = .zero){super.init(frame:frame)}
  init(windowScene:UIWindowScene){self.windowScene=windowScene;super.init()}
  func makeKeyAndVisible(){
    if Self.key !== self {rootViewController?.viewDidLoad()}
    Self.key=self
    SwiftUI.windowStyleOverride=overrideUserInterfaceStyle
  }
}
extension UIView {
  var window:UIWindow? {
    if let window=self as? UIWindow{return window}
    if let superview{return superview.window}
    return UIWindow.key ?? (owningController == nil ? nil:UIWindow.previewWindow)
  }
}
enum UIBackgroundFetchResult {case newData,noData,failed}
@MainActor @preconcurrency protocol UIApplicationDelegate:AnyObject {
  func application(_ application:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?)->Bool
  func application(_ application:UIApplication,configurationForConnecting session:UISceneSession,options:UIScene.ConnectionOptions)->UISceneConfiguration
}
extension UIApplicationDelegate {
  func application(_ application:UIApplication,didFinishLaunchingWithOptions options:[UIApplication.LaunchOptionsKey:Any]?)->Bool{true}
  func application(_ application:UIApplication,configurationForConnecting session:UISceneSession,options:UIScene.ConnectionOptions)->UISceneConfiguration{
    UISceneConfiguration(name:nil,sessionRole:session.role)
  }
}
@propertyWrapper struct UIApplicationDelegateAdaptor<Delegate:UIApplicationDelegate> {
  let wrappedValue:Delegate
  init(make:()->Delegate){
    let instance=make()
    wrappedValue=instance
    UIApplication.shared.delegate=instance
    if instance.application(.shared,didFinishLaunchingWithOptions:nil){
      PocketSceneConnection.connect(instance)
    }
  }
}
@MainActor @preconcurrency protocol UIWindowSceneDelegate:AnyObject {
  func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options:UIScene.ConnectionOptions)
  func scene(_ scene:UIScene,openURLContexts contexts:Set<UIOpenURLContext>)
  func sceneWillEnterForeground(_ scene:UIScene)
  func sceneDidBecomeActive(_ scene:UIScene)
  func sceneWillResignActive(_ scene:UIScene)
  func sceneDidEnterBackground(_ scene:UIScene)
}
extension UIWindowSceneDelegate {
  func scene(_ scene:UIScene,willConnectTo session:UISceneSession,options:UIScene.ConnectionOptions){}
  func scene(_ scene:UIScene,openURLContexts contexts:Set<UIOpenURLContext>){}
  func sceneWillEnterForeground(_ scene:UIScene){}
  func sceneDidBecomeActive(_ scene:UIScene){}
  func sceneWillResignActive(_ scene:UIScene){}
  func sceneDidEnterBackground(_ scene:UIScene){}
}
// Retain the app's selected delegate for the lifetime of this worker.
// Keep this hook independent of NotificationCenter subscriptions.
enum PocketSceneConnection {
  static var make:((AnyClass)->(any UIWindowSceneDelegate)?)?
  static var receivesURLs=false
  static func connect(_ delegate:any UIApplicationDelegate,fallback:(any UIWindowSceneDelegate)?=nil){
    let scene=UIWindowScene.preview
    let session=UISceneSession(),options=UIScene.ConnectionOptions()
    let config=delegate.application(.shared,configurationForConnecting:session,options:options)
    guard let target=config.delegateClass.flatMap({make?($0)}) ?? fallback else{return}
    scene.delegate=target
    target.scene(scene,willConnectTo:session,options:options)
    if receivesURLs {
      UIApplication.shared.sceneURLHandler={url in
        target.scene(scene,openURLContexts:[UIOpenURLContext(url:url)])
      }
    }
    SwiftUI.windowScenePhaseDidChange={phase in
      if phase == .active {
        target.sceneWillEnterForeground(scene)
        target.sceneDidBecomeActive(scene)
      }else{
        target.sceneWillResignActive(scene)
        target.sceneDidEnterBackground(scene)
      }
    }
    if environmentValues.scenePhase == .active {SwiftUI.windowScenePhaseDidChange?(.active)}
  }
}
struct PocketDelegateApp:SwiftUI.App {
  let delegate:any UIApplicationDelegate
  let sceneDelegate:(any UIWindowSceneDelegate)?
  init(_ delegate:any UIApplicationDelegate,_ sceneDelegate:(any UIWindowSceneDelegate)?){
    self.delegate=delegate
    UIApplication.shared.delegate=delegate
    self.sceneDelegate=sceneDelegate
    guard delegate.application(.shared,didFinishLaunchingWithOptions:nil) else{return}
    if let sceneDelegate {PocketSceneConnection.connect(delegate,fallback:sceneDelegate)}
  }
  var body:some Scene {
    WindowGroup {
      if let window=UIWindow.key,let root=window.rootViewController {
        window.host(root.preview())
      }else{
        Text("The app delegate did not present a window. Storyboard launch requires iOS.")
      }
    }
  }
}
