#sourceLocation(file:"PocketSwift+Application.swift",line:1)
// Only dispatch app-local URLs within this worker. Never launch a system
// settings panel, visit a web page or send the URL to a server.
private var previewURLHandlers:[UInt64:(URL)->Void]=[:]
private func previewCanOpenURL(_ url: URL) -> Bool {
  guard let scheme = url.scheme?.lowercased(),
    !["file","app-settings","http","https","javascript","data"].contains(scheme)
  else { return false }
  return !previewURLHandlers.isEmpty || UIApplication.shared.sceneURLHandler != nil
}
struct OpenURLAction {
  enum Result {case handled, discarded, systemAction}
  private let handler:(URL)->Result
  init(handler:@escaping (URL)->Result){self.handler=handler}
  func callAsFunction(_ url:URL,completion:@escaping(Bool)->Void={_ in}){
    switch handler(url){
    case .handled:completion(true)
    case .discarded:completion(false)
    case .systemAction:
      guard previewCanOpenURL(url) else{completion(false);return}
      let handlers=previewURLHandlers.values
      let scene=UIApplication.shared.sceneURLHandler
      scene?(url)
      for handle in handlers{handle(url)}
      completion(!handlers.isEmpty || scene != nil)
    }
  }
}
struct UIBackgroundTaskIdentifier:Hashable{
  var rawValue:Int
  static let invalid=Self(rawValue:0)
}
final class UIApplication {
  var sceneURLHandler:((URL)->Void)?
  private var identifier=0
  private var tasks=[UIBackgroundTaskIdentifier:SwiftUI.DispatchWorkItem]()
  func beginBackgroundTask(withName name:String?=nil,expirationHandler:(()->Void)?=nil)->UIBackgroundTaskIdentifier{
    identifier &+= 1
    let id=UIBackgroundTaskIdentifier(rawValue:identifier)
    let task=SwiftUI.DispatchWorkItem{[weak self] in
      guard self?.tasks.removeValue(forKey:id) != nil else{return}
      expirationHandler?()
    }
    tasks[id]=task
    DispatchQueue.main.asyncAfter(deadline:.now()+30,execute:task)
    return id
  }
  func endBackgroundTask(_ id:UIBackgroundTaskIdentifier){tasks.removeValue(forKey:id)?.cancel()}
  enum Action {case resignFirstResponder}
  @discardableResult func sendAction(_ action:Action,to:Any?,from:Any?,for event:Any?)->Bool {
    SwiftUI.resignKeyboard()
  }
  static let shared=UIApplication()
  weak var delegate:AnyObject?
  // Local app state only. Never change the host's sleep policy or icon.
  var applicationIconBadgeNumber=0
  var isIdleTimerDisabled=false
  // Only preview-local files are mounted, independent of the host's lock state.
  var isProtectedDataAvailable:Bool{true}
  var isRegisteredForRemoteNotifications:Bool{false}
  func registerForRemoteNotifications(){}
  func unregisterForRemoteNotifications(){}
  static let openSettingsURLString="app-settings:"
  static let openNotificationSettingsURLString="app-settings:notifications"
  func canOpenURL(_ url: URL) -> Bool { previewCanOpenURL(url) }
  @discardableResult func openURL(_ url: URL) -> Bool {
    guard canOpenURL(url) else { return false }
    open(url)
    return true
  }
  func open(_ url:URL,options:[String:Any]=[:],completionHandler:((Bool)->Void)?=nil) {
    OpenURLAction{_ in .systemAction}(url){completionHandler?($0)}
  }
}
private enum PocketURLKey:SwiftUI.EnvironmentKey{
  static let defaultValue=OpenURLAction{_ in .systemAction}
}
extension EnvironmentValues {
  var openURL:OpenURLAction {
    get{self[PocketURLKey.self]}
    set{
      self[PocketURLKey.self]=newValue
      openInlineLink={if let url=URL(string:$0){newValue(url)}}
    }
  }
}
let NSUserActivityTypeBrowsingWeb="NSUserActivityTypeBrowsingWeb"
final class NSUserActivity:SwiftUI.NSObject{
  let activityType:String
  var webpageURL:URL?
  var title:String?
  var userInfo:[AnyHashable:Any]?
  init(activityType:String){self.activityType=activityType}
}
// A single optional, local launch event. It never opens the URL in
// the browser or reads a domain's association file.
private var previewLaunchURL=ProcessInfo.processInfo.environment["POCKET_PREVIEW_URL"].flatMap{URL(string:$0)}
private var previewActivities:[UInt64:(NSUserActivity)->Void]=[:]
private func deliverLaunchURL(){
  guard let url=previewLaunchURL,let scheme=url.scheme?.lowercased() else{return}
  let web=scheme=="https" || scheme=="http"
  if web && !previewActivities.isEmpty {
    previewLaunchURL=nil
    let item=NSUserActivity(activityType:NSUserActivityTypeBrowsingWeb)
    item.webpageURL=url
    for handler in previewActivities.values{handler(item)}
  }else if !previewURLHandlers.isEmpty{
    previewLaunchURL=nil
    for handler in previewURLHandlers.values{handler(url)}
  }
}
private struct ActivityListener:SwiftUI.Primitive {
  let content:any View
  let activityType:String
  let action:(NSUserActivity)->Void
  func emit(_ parent:UInt32,_ key:UInt64){
    if visibleBranch && activityType==NSUserActivityTypeBrowsingWeb{previewActivities[key]=action}
    content.onAppear{deliverLaunchURL()}.onDisappear{previewActivities[key]=nil}.emit(parent,path(key,38))
  }
}
private struct URLListener:SwiftUI.Primitive {
  let content:any View
  let action:(URL)->Void
  func emit(_ parent:UInt32,_ key:UInt64){
    if visibleBranch{previewURLHandlers[key]=action}
    content.onAppear{deliverLaunchURL()}.onDisappear{previewURLHandlers[key]=nil}.emit(parent,path(key,37))
  }
}
extension View {
  func onOpenURL(perform action:@escaping(URL)->Void)->some View{URLListener(content:self,action:action)}
  func onContinueUserActivity(_ type:String,perform action:@escaping(NSUserActivity)->Void)->some View{
    ActivityListener(content:self,activityType:type,action:action)
  }
}
struct Link: View {
  @Environment(\.openURL) private var openURL
  let destination:URL
  let label:Group
  init(destination:URL,@ViewBuilder label:()->Group){self.destination=destination;self.label=label()}
  init(_ title:String,destination:URL){self.init(destination:destination){Text(title)}}
  var body:some View{ Button(action:{openURL(destination)}){label} }
}
