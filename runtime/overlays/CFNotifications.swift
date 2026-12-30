#sourceLocation(file:"PocketSwift+CFNotifications.swift",line:1)
// A preview owns its notification center. No notifications cross worker,
// browser, process or device boundaries.
struct CFNotificationName:RawRepresentable,Hashable {
  let rawValue:String
  init(rawValue:String){self.rawValue=rawValue}
  init(_ value:String){self.init(rawValue:value)}
}
enum CFNotificationSuspensionBehavior:Int {
  case drop=1,coalesce,hold,deliverImmediately
}
typealias CFNotificationCallback=(CFNotificationCenter?,UnsafeMutableRawPointer?,CFNotificationName?,UnsafeRawPointer?,CFDictionary?)->Void
final class CFNotificationCenter {
  fileprivate static let darwin=CFNotificationCenter()
  fileprivate static let local=CFNotificationCenter()
  fileprivate struct Observer {
    let pointer:UnsafeMutableRawPointer?
    let callback:CFNotificationCallback
    let name:String?
    let object:UnsafeRawPointer?
  }
  fileprivate var next=0
  fileprivate var observers:[Int:Observer]=[:]
}
func CFNotificationCenterGetDarwinNotifyCenter()->CFNotificationCenter{.darwin}
func CFNotificationCenterGetLocalCenter()->CFNotificationCenter{.local}
func CFNotificationCenterAddObserver(_ center:CFNotificationCenter?,_ observer:UnsafeRawPointer?,
    _ callback:@escaping CFNotificationCallback,_ name:CFString?,_ object:UnsafeRawPointer?,
    _ behavior:CFNotificationSuspensionBehavior){
  guard let center,center.observers.count<4096 else{return}
  center.next &+= 1
  center.observers[center.next] = .init(pointer:UnsafeMutableRawPointer(mutating:observer),
    callback:callback,name:name,object:object)
}
func CFNotificationCenterRemoveObserver(_ center:CFNotificationCenter?,_ observer:UnsafeRawPointer?,
    _ name:CFNotificationName?,_ object:UnsafeRawPointer?){
  guard let center else{return}
  center.observers=center.observers.filter{ _,item in
    item.pointer != UnsafeMutableRawPointer(mutating:observer) ||
      (name != nil && name?.rawValue != item.name) || (object != nil && item.object != object)
  }
}
func CFNotificationCenterRemoveEveryObserver(_ center:CFNotificationCenter?,_ observer:UnsafeRawPointer?){
  CFNotificationCenterRemoveObserver(center,observer,nil,nil)
}
func CFNotificationCenterPostNotification(_ center:CFNotificationCenter?,_ name:CFNotificationName,
    _ object:UnsafeRawPointer?,_ info:CFDictionary?,_ immediately:Bool){
  guard let center else{return}
  let darwin=center === CFNotificationCenter.darwin
  // A synchronous observer may release another observer or add a new one.
  // Check liveness at dispatch time, using the original registration order.
  for key in center.observers.keys.sorted(){
    guard let item=center.observers[key],item.name==nil || item.name==name.rawValue,
          darwin || item.object==nil || item.object==object else{continue}
    item.callback(center,item.pointer,name,darwin ? nil:object,darwin ? nil:info)
  }
}
