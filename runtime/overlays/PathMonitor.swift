#sourceLocation(file:"PocketSwift+PathMonitor.swift",line:1)
// The virtual path follows the same Display control as URLSession and
// Reachability. Connectivity is not permission to send an HTTP request.
struct NWInterface:Hashable,Sendable,CustomDebugStringConvertible {
  enum InterfaceType:Hashable,Sendable { case other,wifi,cellular,wiredEthernet,loopback }
  let type:InterfaceType
  let name:String
  let index:Int
  var debugDescription:String { name }
}

struct NWPath:Equatable,Sendable,CustomDebugStringConvertible {
  enum Status:Hashable,Sendable { case satisfied,unsatisfied,requiresConnection }
  enum UnsatisfiedReason:Hashable,Sendable { case notAvailable,cellularDenied,wifiDenied,localNetworkDenied,vpnInactive }
  let status:Status
  let unsatisfiedReason:UnsatisfiedReason
  let availableInterfaces:[NWInterface]
  var isExpensive:Bool { false }
  var isConstrained:Bool { false }
  var supportsIPv4:Bool { status == .satisfied }
  var supportsIPv6:Bool { status == .satisfied }
  var supportsDNS:Bool { status == .satisfied }
  func usesInterfaceType(_ type:NWInterface.InterfaceType)->Bool {
    status == .satisfied && availableInterfaces.contains { $0.type == type }
  }
  var debugDescription:String { status == .satisfied ? "satisfied (preview Wi-Fi)" : "unsatisfied" }
  fileprivate init(disconnected:Bool,allowsWiFi:Bool) {
    let available = !disconnected && allowsWiFi
    status = available ? .satisfied : .unsatisfied
    unsatisfiedReason = allowsWiFi ? .notAvailable : .wifiDenied
    availableInterfaces = available ? [NWInterface(type:.wifi,name:"en0",index:1)] : []
  }
}

final class NWPathMonitor:@unchecked Sendable {
  private let allowsWiFi:Bool
  private var observation:AnyCancellable?
  private var stopped=false
  private(set) var currentPath=NWPath(disconnected:true,allowsWiFi:true)
  private(set) var queue:DispatchQueue?
  var pathUpdateHandler:((NWPath)->Void)?
  init(){allowsWiFi=true}
  init(requiredInterfaceType type:NWInterface.InterfaceType){allowsWiFi=type == .wifi}
  init(prohibitedInterfaceTypes types:[NWInterface.InterfaceType]){allowsWiFi = !types.contains(.wifi)}
  func start(queue:DispatchQueue){
    guard !stopped, self.queue==nil else{return}
    self.queue=queue
    observation=SwiftUI.previewNetworkChanges.sink { [weak self] offline in
      self?.received(offline)
    }
    received(SwiftUI.previewNetworkOffline,initial:true)
  }
  private func received(_ offline:Bool,initial:Bool=false) {
    let next=NWPath(disconnected:offline,allowsWiFi:allowsWiFi)
    guard !stopped, initial || next != currentPath else{return}
    currentPath=next
    queue?.async { [weak self] in
      guard let self, !self.stopped else{return}
      self.pathUpdateHandler?(next)
    }
  }
  func cancel(){
    stopped=true
    observation?.cancel()
    observation=nil
    pathUpdateHandler=nil
    queue=nil
  }
  deinit { cancel() }
}
#sourceLocation()
