#sourceLocation(file:"PocketSwift+WatchSession.swift",line:1)
// The browser has no watch transport. Expose that via the normal availability
// checks and fail unguarded calls instead of simulating a paired device.
enum WCSessionActivationState:Int {case notActivated,inactive,activated}
enum WCError:Error {case deviceNotPaired}
protocol WCSessionDelegate:AnyObject {
  func session(_ session:WCSession,didFinish fileTransfer:WCSessionFileTransfer,error:Error?)
  func session(_ session:WCSession,activationDidCompleteWith activationState:WCSessionActivationState,error:Error?)
}
extension WCSessionDelegate{
  func session(_ session:WCSession,didFinish fileTransfer:WCSessionFileTransfer,error:Error?){}
}
struct WCSessionFile{
  let fileURL:URL
  let metadata:[String:Any]?
}
final class WCSessionFileTransfer{
  let file:WCSessionFile
  var isTransferring:Bool{false}
  init(file:WCSessionFile){self.file=file}
  func cancel(){}
}
final class WCSession {
  static let `default`=WCSession()
  static func isSupported()->Bool{false}
  weak var delegate:(any WCSessionDelegate)?
  let activationState=WCSessionActivationState.notActivated
  let isPaired=false,isReachable=false,isWatchAppInstalled=false,isComplicationEnabled=false
  let remainingComplicationUserInfoTransfers=0
  let receivedApplicationContext:[String:Any]=[:]
  func activate(){
    delegate?.session(self,activationDidCompleteWith:.notActivated,error:WCError.deviceNotPaired)
  }
  func sendMessage(_ message:[String:Any],replyHandler:(([String:Any])->Void)?,errorHandler:((Error)->Void)?=nil){
    errorHandler?(WCError.deviceNotPaired)
  }
  func updateApplicationContext(_ context:[String:Any])throws{throw WCError.deviceNotPaired}
  func sendMessageData(_ data:Data,replyHandler:((Data)->Void)?,errorHandler:((Error)->Void)?=nil){
    DispatchQueue.main.async{errorHandler?(WCError.deviceNotPaired)}
  }
  @discardableResult func transferFile(_ file:URL,metadata:[String:Any]?)->WCSessionFileTransfer{
    let transfer=WCSessionFileTransfer(file:WCSessionFile(fileURL:file,metadata:metadata))
    DispatchQueue.main.async{self.delegate?.session(self,didFinish:transfer,error:WCError.deviceNotPaired)}
    return transfer
  }
  func transferCurrentComplicationUserInfo(_ info:[String:Any]){}
}
