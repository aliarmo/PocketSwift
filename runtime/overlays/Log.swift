#sourceLocation(file: "PocketSwift+Log.swift", line: 1)
// WASI runs a single event loop. A synchronous block never yields to
// another job. Copies must still refer to the same protected state.
struct OSAllocatedUnfairLock<State>:@unchecked Sendable {
  private final class Storage {
    var value:State
    init(_ state:State){value=state}
  }
  private let storage:Storage
  init(initialState:State){storage=Storage(initialState)}
  init(uncheckedState:State){storage=Storage(uncheckedState)}
  func withLock<R>(_ body:(inout State)throws->R) rethrows->R{try body(&storage.value)}
  func withLockUnchecked<R>(_ body:(inout State)throws->R) rethrows->R{try body(&storage.value)}
}
extension OSAllocatedUnfairLock where State==Void {
  init(){self.init(initialState:())}
  func withLock<R>(_ body:()throws->R) rethrows->R{try body()}
  func withLockUnchecked<R>(_ body:()throws->R) rethrows->R{try body()}
}
// Console-only output. Do not expose private interpolations in browser logs.
enum OSLogPrivacy { case `public`, `private`, auto }
struct OSLog {
  let subsystem:String
  let category:String
  static let `default`=Self(subsystem:"",category:"default")
  static let disabled=Self(subsystem:"",category:"disabled")
}
enum OSLogType {case `default`,info,debug,error,fault}
enum OSSignpostType {case event,begin,end}
// Legacy formats can contain private interpolations. Keep a lightweight
// count in the worker and do not print the format, arguments or signposts.
private var previewLogEvents=0
func os_log(_ type:OSLogType,log:OSLog = .default,_ format:StaticString,_ args:Any...){
  previewLogEvents &+= 1
}
func os_log(_ format:StaticString,log:OSLog = .default,type:OSLogType = .default,_ args:Any...){
  previewLogEvents &+= 1
}
func os_signpost(_ type:OSSignpostType,log:OSLog,name:StaticString,_ format:StaticString="",_ args:Any...){
  previewLogEvents &+= 1
}
struct OSLogMessage: ExpressibleByStringInterpolation {
  let text: String
  init(stringLiteral value: String) { text = value }
  init(stringInterpolation: StringInterpolation) { text = stringInterpolation.value }
  struct StringInterpolation: StringInterpolationProtocol {
    var value = ""
    init(literalCapacity: Int, interpolationCount: Int) { value.reserveCapacity(literalCapacity) }
    mutating func appendLiteral(_ text: String) { value += text }
    mutating func appendInterpolation<T>(_ item: T, privacy: OSLogPrivacy = .auto) {
      value += privacy == .public ? String(describing: item) : "<private>"
    }
  }
}
struct Logger {
  private let category: String
  init(subsystem: String = "", category: String = "") { self.category = category }
  func log(_ message: OSLogMessage) { print("[\(category)] \(message.text)") }
  func debug(_ message: OSLogMessage) { log(message) }
  func info(_ message: OSLogMessage) { log(message) }
  func notice(_ message: OSLogMessage) { log(message) }
  func warning(_ message: OSLogMessage) { log(message) }
  func error(_ message: OSLogMessage) { log(message) }
  func fault(_ message: OSLogMessage) { log(message) }
}
