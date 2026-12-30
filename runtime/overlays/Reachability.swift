#sourceLocation(file:"PocketSwift+Reachability.swift",line:1)
// Preview the two connection states controlled by Display options. No DNS
// lookup, reachability probe or inspection of the host network is performed.
extension Notification.Name {
  static let reachabilityChanged=Self("reachabilityChanged")
}
class Reachability {
  enum Connection:CustomStringConvertible {
    case unavailable,wifi,cellular
    var description:String {
      switch self {case .unavailable:return "No Connection";case .wifi:return "WiFi";case .cellular:return "Cellular"}
    }
  }
  var connection:Connection { SwiftUI.previewNetworkOffline ? .unavailable : .wifi }
  var allowsCellularConnection=true
  var whenReachable:((Reachability)->Void)?
  var whenUnreachable:((Reachability)->Void)?
  private var observation:AnyCancellable?
  init() throws {}
  convenience init(hostname:String) throws {try self.init()}
  func startNotifier() throws {
    guard observation == nil else{return}
    observation=SwiftUI.previewNetworkChanges.sink { [weak self] _ in self?.changed() }
    changed()
  }
  func stopNotifier(){observation?.cancel();observation=nil}
  private func changed(){
    (connection != .unavailable ? whenReachable : whenUnreachable)?(self)
    NotificationCenter.default.post(name:.reachabilityChanged,object:self)
  }
  deinit {stopNotifier()}
}
#sourceLocation()
