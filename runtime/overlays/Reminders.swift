#sourceLocation(file:"PocketSwift+Reminders.swift",line:1)
// Preview-local, deterministic queue. No OS permission dialog, external
// delivery, background scheduler or shared device container is involved.
enum UNAuthorizationStatus:Int { case notDetermined,denied,authorized,provisional,ephemeral }
let UNNotificationDismissActionIdentifier="com.apple.UNNotificationDismissActionIdentifier"
let UNNotificationDefaultActionIdentifier="com.apple.UNNotificationDefaultActionIdentifier"
extension NSString {
  static func localizedUserNotificationString(forKey key:String,arguments:[CVarArg]?)->String{
    let value=String(localized:key)
    guard let args=arguments,!args.isEmpty else{return value}
    return String(format:value,arguments:args)
  }
}
struct UNAuthorizationOptions:OptionSet {
  let rawValue:UInt
  static let badge=Self(rawValue:1),sound=Self(rawValue:2),alert=Self(rawValue:4)
  static let provisional=Self(rawValue:64)
}
enum UNNotificationSetting:Int{case notSupported,disabled,enabled}
struct UNNotificationSettings {
  let authorizationStatus:UNAuthorizationStatus
  var options:UNAuthorizationOptions=[]
  var notificationCenterSetting:UNNotificationSetting{
    authorizationStatus == .authorized || authorizationStatus == .provisional ? .enabled:.disabled
  }
  var alertSetting:UNNotificationSetting{
    authorizationStatus == .authorized && options.contains(.alert) ? .enabled:.disabled
  }
  var lockScreenSetting:UNNotificationSetting{alertSetting}
  var badgeSetting:UNNotificationSetting{options.contains(.badge) ? .enabled:.disabled}
  var soundSetting:UNNotificationSetting{options.contains(.sound) ? .enabled:.disabled}
}
struct UNNotificationSound { static let `default`=Self() }
class UNNotificationContent {
  func mutableCopy()->Any{
    let result=UNMutableNotificationContent()
    result.categoryIdentifier=categoryIdentifier
    result.title=title;result.subtitle=subtitle;result.body=body
    result.sound=sound;result.userInfo=userInfo;result.badge=badge
    return result
  }
  var categoryIdentifier=""
  fileprivate(set) var title="",subtitle="",body=""
  fileprivate(set) var sound:UNNotificationSound?
  fileprivate(set) var userInfo:[AnyHashable:Any]=[:]
  fileprivate(set) var badge:NSNumber?
}
final class UNMutableNotificationContent:UNNotificationContent {
  override var title:String { get{super.title} set{super.title=newValue} }
  override var subtitle:String { get{super.subtitle} set{super.subtitle=newValue} }
  override var body:String { get{super.body} set{super.body=newValue} }
  override var sound:UNNotificationSound? {get{super.sound} set{super.sound=newValue}}
  override var userInfo:[AnyHashable:Any] {get{super.userInfo} set{super.userInfo=newValue}}
  override var badge:NSNumber? {get{super.badge} set{super.badge=newValue}}
}
class UNNotificationTrigger {
  let repeats:Bool
  init(repeats:Bool){ self.repeats=repeats }
}
final class UNCalendarNotificationTrigger:UNNotificationTrigger {
  let dateComponents:DateComponents
  init(dateMatching:DateComponents,repeats:Bool){
    self.dateComponents=dateMatching
    super.init(repeats:repeats)
  }
  func nextTriggerDate()->Date? {
    let calendar=dateComponents.calendar ?? Calendar.current
    return calendar.nextDate(after:Date(),matching:dateComponents,matchingPolicy:.nextTime)
  }
}
final class UNTimeIntervalNotificationTrigger:UNNotificationTrigger {
  let timeInterval:TimeInterval
  private let start=Date()
  init(timeInterval:TimeInterval,repeats:Bool){
    self.timeInterval=timeInterval
    super.init(repeats:repeats)
  }
  func nextTriggerDate()->Date? {
    guard timeInterval>0 else{return nil}
    let elapsed=Date().timeIntervalSince(start)
    if elapsed >= timeInterval && !repeats {return nil}
    return start.addingTimeInterval((floor(elapsed/timeInterval)+1)*timeInterval)
  }
}
struct UNNotificationRequest {
  let identifier:String
  let content:UNNotificationContent
  let trigger:UNNotificationTrigger?
  init(identifier:String,content:UNNotificationContent,trigger:UNNotificationTrigger?){
    self.identifier=identifier
    self.trigger=trigger
    let copy=UNNotificationContent()
    copy.title=content.title; copy.subtitle=content.subtitle; copy.body=content.body
    copy.categoryIdentifier=content.categoryIdentifier
    copy.sound=content.sound;copy.userInfo=content.userInfo;copy.badge=content.badge
    self.content=copy
  }
}
struct UNNotificationAction:Hashable {
  struct Options:OptionSet,Hashable{
    let rawValue:Int
    static let foreground=Options(rawValue:1),destructive=Options(rawValue:2)
  }
  let identifier:String
  let title:String
  let options:Options
  init(identifier:String,title:String,options:Options=[]){
    self.identifier=identifier;self.title=title;self.options=options
  }
}
struct UNNotificationCategory:Hashable {
  struct Options:OptionSet,Hashable{let rawValue:Int}
  let identifier:String
  let actions:[UNNotificationAction]
  let intentIdentifiers:[String]
  let options:Options
  init(identifier:String,actions:[UNNotificationAction],intentIdentifiers:[String],options:Options=[]){
    self.identifier=identifier;self.actions=actions;self.intentIdentifiers=intentIdentifiers;self.options=options
  }
}
struct UNNotification {let request:UNNotificationRequest;let date:Date}
struct UNNotificationResponse {let actionIdentifier:String; let notification:UNNotification}
struct UNNotificationPresentationOptions:OptionSet {
  let rawValue:Int
  static let banner=Self(rawValue:1),sound=Self(rawValue:2),badge=Self(rawValue:4),list=Self(rawValue:8),alert=Self(rawValue:16)
}
protocol UNUserNotificationCenterDelegate:AnyObject{
  func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse,withCompletionHandler completionHandler:@escaping()->Void)
  func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler completionHandler:@escaping(UNNotificationPresentationOptions)->Void)
}
extension UNUserNotificationCenterDelegate{
  func userNotificationCenter(_ center:UNUserNotificationCenter,didReceive response:UNNotificationResponse,withCompletionHandler completionHandler:@escaping()->Void){completionHandler()}
  func userNotificationCenter(_ center:UNUserNotificationCenter,willPresent notification:UNNotification,withCompletionHandler completionHandler:@escaping(UNNotificationPresentationOptions)->Void){completionHandler([])}
}
final class UNUserNotificationCenter {
  weak var delegate:(any UNUserNotificationCenterDelegate)?
  private var categories=Set<UNNotificationCategory>()
  func setNotificationCategories(_ items:Set<UNNotificationCategory>){categories=items}
  func notificationCategories()async->Set<UNNotificationCategory>{categories}
  private static let center=UNUserNotificationCenter()
  static func current()->UNUserNotificationCenter{center}
  private var status:UNAuthorizationStatus = .notDetermined
  private var pending:[UNNotificationRequest]=[]
  private var permissions:UNAuthorizationOptions=[]
  func notificationSettings()async ->UNNotificationSettings{UNNotificationSettings(authorizationStatus:status,options:permissions)}
  func getNotificationSettings(completionHandler:@escaping (UNNotificationSettings)->Void){
    SwiftUI.DispatchQueue.main.async{completionHandler(UNNotificationSettings(authorizationStatus:self.status,options:self.permissions))}
  }
  func requestAuthorization(options:UNAuthorizationOptions,completionHandler:@escaping (Bool,Swift.Error?)->Void){
    permissions.formUnion(options)
    status=options.contains(.provisional) ? .provisional : .authorized
    SwiftUI.DispatchQueue.main.async{completionHandler(true,nil)}
  }
  func requestAuthorization(options: UNAuthorizationOptions) async throws ->Bool{
    permissions.formUnion(options)
    status=options.contains(.provisional) ? .provisional : .authorized
    return true
  }
  func pendingNotificationRequests() async ->[UNNotificationRequest]{pending}
  func add(_ request:UNNotificationRequest,withCompletionHandler completionHandler:((Swift.Error?)->Void)?=nil){
    pending.removeAll{$0.identifier==request.identifier}
    if request.trigger != nil {pending.append(request)}
    completionHandler?(nil)
  }
  func add(_ request:UNNotificationRequest)async throws {add(request,withCompletionHandler:nil)}
  func removePendingNotificationRequests(withIdentifiers ids:[String]){
    let keys=Set(ids)
    pending.removeAll{keys.contains($0.identifier)}
  }
  func removeAllPendingNotificationRequests(){pending.removeAll()}
  func removeAllDeliveredNotifications(){}
}
