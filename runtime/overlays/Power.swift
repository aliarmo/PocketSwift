#sourceLocation(file:"PocketSwift+Power.swift",line:1)
// Local simulation. The browser never inspects the host battery or raises
// a system-wide power event. This NotificationCenter belongs to the app.
extension ProcessInfo {
  var isLowPowerModeEnabled:Bool { SwiftUI.previewLowPowerMode }
}
extension NSValue {
  var cgRectValue:SwiftUI.CGRect {
    let r=rectValue
    return SwiftUI.CGRect(x:Double(r.minX),y:Double(r.minY),width:Double(r.width),height:Double(r.height))
  }
}
extension Notification.Name {
  static var NSMetadataQueryDidFinishGathering:Self{Self("NSMetadataQueryDidFinishGatheringNotification")}
  static var NSMetadataQueryDidUpdate:Self{Self("NSMetadataQueryDidUpdateNotification")}
  static var NSProcessInfoPowerStateDidChange:Self {Self("NSProcessInfoPowerStateDidChangeNotification")}
}
extension UITextField {
  static let textDidBeginEditingNotification=Notification.Name("UITextFieldTextDidBeginEditingNotification")
}
private final class PocketNotificationObserver: Foundation.NSObject {
  weak var center: NotificationCenter?
  weak var owner: AnyObject?
  weak var object: AnyObject?
  let name: Notification.Name?
  var token: SwiftUI.AnyCancellable?
  init(_ center:NotificationCenter,_ owner:AnyObject?,_ name:Notification.Name?,_ object:AnyObject?) {
    self.center=center
    self.name=name
    self.object=object
    super.init()
    self.owner=owner ?? self
  }
}
private var localObservers:[PocketNotificationObserver]=[]
extension NotificationCenter {
  // WASI has a single run loop. A block submitted to the main queue while
  // posting on that loop is delivered synchronously, like a nil queue.
  @discardableResult
  func addObserver(forName name:Notification.Name?,object:AnyObject?,queue:SwiftUI.DispatchQueue?,
                   using handler:@escaping (Notification)->Void)->Foundation.NSObjectProtocol{
    localObservers.removeAll{$0.owner==nil}
    let entry=PocketNotificationObserver(self,nil,name,object)
    if let name{
      entry.token=publisher(for:name,object:object).sink(receiveValue:handler)
    }else{
      entry.token=SwiftUI.previewNotifications.sink { message in
        guard message.0==ObjectIdentifier(self),let event=message.1 as? Notification,
              object==nil || event.object as AnyObject? === object else{return}
        handler(event)
      }
    }
    localObservers.append(entry)
    return entry
  }
  func removeObserver(_ observer:AnyObject,name:Notification.Name?=nil,object:AnyObject?=nil){
    localObservers.removeAll { entry in
      let match=entry.center === self && entry.owner === observer &&
        (name==nil || entry.name==name) && (object==nil || entry.object === object)
      guard entry.owner==nil || match else{return false}
      entry.token?.cancel()
      return true
    }
  }
  func addObserver<Owner:AnyObject,Output>(_ owner:Owner,selector:@escaping (Owner)->(Notification)->Output,name:Notification.Name,object:AnyObject?){
    addObserver(owner,selector:{ [weak owner] (note:Notification) in
      if let owner {_ = selector(owner)(note)}
    },name:name,object:object)
  }
  func addObserver<Owner:AnyObject,Output>(_ owner:Owner,selector:@escaping (Owner)->()->Output,name:Notification.Name,object:AnyObject?){
    addObserver(owner,selector:{ [weak owner] (_:Notification) in
      if let owner {_ = selector(owner)()}
    },name:name,object:object)
  }
  func addObserver(_ owner:AnyObject,selector:@escaping (Notification)->Void,name:Notification.Name,object:AnyObject?){
    localObservers.removeAll{$0.owner==nil}
    let entry=PocketNotificationObserver(self,owner,name,object)
    entry.token=publisher(for:name,object:object).sink { [weak owner] note in
      if owner != nil {selector(note)}
    }
    localObservers.append(entry)
  }
  func addObserver(_ owner:AnyObject,selector:@escaping @MainActor ()->Void,name:Notification.Name,object:AnyObject?){
    addObserver(owner,selector:{_ in MainActor.assumeIsolated{selector()}},name:name,object:object)
  }
  func post(_ notification:Notification){
    SwiftUI.previewNotifications.send((ObjectIdentifier(self),notification))
  }
  func post(name:Notification.Name,object:Any?=nil,userInfo:[AnyHashable:Any]?=nil){
    post(Notification(name:name,object:object,userInfo:userInfo))
  }
  func publisher(for name:Notification.Name,object:AnyObject?=nil)->SwiftUI.AnyPublisher<Notification,Never>{
    if name.rawValue.hasPrefix("UIKeyboard") || name == UITextField.textDidBeginEditingNotification {
      SwiftUI.keyboardFocusDidChange={phase,count in
        let screen=UIScreen.main
        if phase != 2 {
          let frame=SwiftUI.CGRect(x:0,y:screen.bounds.maxY,width:screen.bounds.width,height:0)
          let suffix=phase>0 ? "Show":"Hide"
          for event in ["Will","Did"] {
            NotificationCenter.default.post(name:Notification.Name("UIKeyboard"+event+suffix+"Notification"),
              object:screen,userInfo:["UIKeyboardFrameEndUserInfoKey":frame])
          }
        }
        if phase>0 {
          let field=UITextField()
          field.endOfDocument=count
          NotificationCenter.default.post(name:UITextField.textDidBeginEditingNotification,object:field)
        }
      }
    }
    if name.rawValue.hasPrefix("UIApplication") {
      SwiftUI.applicationPhaseDidChange={phase in
        let events=phase == .active ? ["WillEnterForeground","DidBecomeActive"]:["WillResignActive","DidEnterBackground"]
        for event in events {
          NotificationCenter.default.post(name:Notification.Name("UIApplication"+event+"Notification"),object:nil)
        }
      }
    }
    if name == .NSProcessInfoPowerStateDidChange {
      SwiftUI.powerModeDidChange={
        NotificationCenter.default.post(name:.NSProcessInfoPowerStateDidChange,object:ProcessInfo.processInfo)
      }
    }
    return SwiftUI.AnyPublisher(owner:self,event:name.rawValue,object:object) { receive in
      SwiftUI.previewNotifications.sink { message in
        guard message.0==ObjectIdentifier(self),let event=message.1 as? Notification,
              event.name==name,object==nil || event.object as AnyObject? === object else{return}
        receive(event)
      }
    }
  }
}
