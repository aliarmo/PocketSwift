import FoundationEssentials
import WASILibc

// All Swift code runs on the same dedicated Worker, including callbacks
// embedded in string interpolations which source feature detection skips.
enum Thread {
  static var isMainThread:Bool{QueueLane.current==nil || QueueLane.current===QueueLane.main}
  static func sleep(forTimeInterval seconds:Double) {
    guard seconds.isFinite,seconds>0 else{return}
    _=WASILibc.usleep(UInt32(min(seconds*1_000_000,Double(UInt32.max))))
  }
}

// All callbacks run in the same Worker as UI actions. Keep one deadline in the
// host, even for many independent timers. A hidden/throttled tab coalesces
// missed repeats rather than replaying a backlog of ticks.
func uptime() -> Double {
  var nanoseconds: UInt64 = 0
  _ = __wasi_clock_time_get(1, 1000, &nanoseconds)  // WASI monotonic clock
  return Double(nanoseconds) * 1e-9
}

typealias CFTimeInterval=Double
func CACurrentMediaTime()->CFTimeInterval{uptime()}
struct DispatchTime {
  fileprivate let seconds: Double
  static let distantFuture=Self(seconds:.infinity)
  static func now() -> Self { Self(seconds: uptime()) }
  static func + (lhs: Self, rhs: Double) -> Self { Self(seconds: lhs.seconds + rhs) }
  static func + (lhs: Self, rhs: DispatchTimeInterval) -> Self { lhs + rhs.seconds }
}
enum DispatchTimeInterval {
  case seconds(Int)
  case milliseconds(Int)
  case microseconds(Int)
  case nanoseconds(Int)
  var seconds: Double {
    switch self {
    case .seconds(let n): return Double(n)
    case .milliseconds(let n): return Double(n) * 1e-3
    case .microseconds(let n): return Double(n) * 1e-6
    case .nanoseconds(let n): return Double(n) * 1e-9
    }
  }
}

final class DispatchWorkItem {
  private var block: (() -> Void)?
  private(set) var isCancelled = false
  init(block: @escaping () -> Void) { self.block = block }
  func cancel() {
    block = nil
    isCancelled = true
  }
  func perform() { block?() }
}

public struct DispatchQoS:Sendable{
  enum QoSClass:Sendable {case userInteractive,userInitiated,defaultPriority,utility,background,unspecified}
  public static let userInteractive=Self(),userInitiated=Self(),`default`=Self(),utility=Self(),background=Self(),unspecified=Self()
}
// A group's completion is tied to its outstanding work, including any
// asynchronous callbacks explicitly entered by the submitted closures.
final class DispatchGroup {
  private var pending=0
  private var notifications:[(DispatchQueue,()->Void)]=[]
  func enter(){pending+=1}
  func wait(){
    precondition(wait(timeout:.distantFuture) == .success,
                 "This group is waiting on an external event. Use notify instead of blocking the preview worker.")
  }
  func wait(timeout:DispatchTime)->DispatchTimeoutResult{
    QueueLane.drain(until:timeout){self.pending==0}
  }
  func leave(){
    guard pending>0 else{return}
    pending-=1
    guard pending==0 else{return}
    let ready=notifications
    notifications.removeAll(keepingCapacity:true)
    for (queue,work) in ready{queue.async(execute:work)}
  }
  func notify(queue:DispatchQueue,execute work:@escaping ()->Void){
    if pending==0{queue.async(execute:work)}
    else{notifications.append((queue,work))}
  }
  func notify(queue:DispatchQueue,execute item:DispatchWorkItem){
    notify(queue:queue,execute:item.perform)
  }
}
struct DispatchWorkItemFlags:OptionSet,Sendable {
  let rawValue:UInt8
  static let barrier=Self(rawValue:1)
}
enum DispatchTimeoutResult {case success,timedOut}
final class DispatchSemaphore {
  private var count:Int
  init(value:Int){count=max(0,value)}
  @discardableResult func signal()->Int{count+=1;return 0}
  func wait(){
    precondition(wait(timeout:.distantFuture) == .success,
                 "A semaphore cannot block the preview worker on an external event.")
  }
  func wait(timeout:DispatchTime)->DispatchTimeoutResult{
    guard QueueLane.drain(until:timeout,ready:{self.count>0}) == .success else{return .timedOut}
    count-=1
    return .success
  }
}
final class DispatchSpecificKey<Value>:@unchecked Sendable {}
// A named queue serializes the pending operations on this worker. A sync
// read must observe writes submitted before it, including barrier writes.
private final class QueueLane:@unchecked Sendable {
  static let main=QueueLane()
  static var current:QueueLane?
  static var scheduled=[QueueLane]()
  let target:QueueLane?
  private var specific=[ObjectIdentifier:(AnyObject,Any)]()
  private var running=false
  var pending=[()->Void]()
  init(target:QueueLane?=nil){self.target=target}
  func set<Value>(_ key:DispatchSpecificKey<Value>,_ value:Value?){
    specific[ObjectIdentifier(key)]=value.map{(key,$0)}
  }
  func get<Value>(_ key:DispatchSpecificKey<Value>)->Value?{
    specific[ObjectIdentifier(key)]?.1 as? Value ?? target?.get(key)
  }
  func invoke<Value>(_ work:()throws->Value) rethrows->Value{
    let prior=Self.current,wasRunning=running
    Self.current=self
    running=true
    defer{Self.current=prior;running=wasRunning}
    return try work()
  }
  // A single WASI thread can finish already-submitted work cooperatively.
  // Never spin waiting for a browser event or reenter a serial queue.
  static func drain(until deadline:DispatchTime,ready:()->Bool)->DispatchTimeoutResult{
    // A producer may continuously resubmit itself. Return control to the
    // scene loop even with a distantFuture deadline and no reachable signal.
    var batches=0
    while !ready(){
      guard batches<1024,uptime()<deadline.seconds,
            let lane=scheduled.first(where:{!$0.running}) else{return .timedOut}
      batches+=1
      lane.flush()
    }
    return .success
  }
  func append(_ work:@escaping()->Void){
    pending.append(scopedCallback(work))
    guard pending.count==1 else{return}
    Self.scheduled.append(self)
    Timer.schedule(deadline:uptime(),interval:0){[weak self] _ in self?.flush()}
  }
  func flush(){
    guard !pending.isEmpty,!running else{return}
    Self.scheduled.removeAll{$0===self}
    let batch=pending
    pending=[]
    invoke{for work in batch{work()}}
  }
}
public struct DispatchQueue:Sendable {
  struct Attributes:OptionSet,Sendable {
    let rawValue:UInt8
    static let concurrent=Self(rawValue:1)
  }
  let label:String
  let qos:DispatchQoS
  private let lane:QueueLane?
  init(label:String="",qos:DispatchQoS = .unspecified,attributes:Attributes=[],target:DispatchQueue?=nil){
    self.label=label
    self.qos=qos
    lane=label.isEmpty ? nil:QueueLane(target:target.map{$0.lane ?? QueueLane.main})
  }
  func setSpecific<T>(key:DispatchSpecificKey<T>,value:T?){(lane ?? QueueLane.main).set(key,value)}
  func getSpecific<T>(key:DispatchSpecificKey<T>)->T?{(lane ?? QueueLane.main).get(key)}
  static func getSpecific<T>(key:DispatchSpecificKey<T>)->T?{
    (QueueLane.current ?? QueueLane.main).get(key)
  }
  public static let main = Self()
  // Both queues yield through the WASI worker's single-threaded event loop.
  public static func global(qos:DispatchQoS = .default) -> Self { Self(label:"global",qos:qos,attributes:.concurrent) }
  func async(execute work: @escaping () -> Void) {
    guard let lane else{asyncAfter(deadline:.now(),execute:work);return}
    lane.append(work)
  }
  func async(flags:DispatchWorkItemFlags,execute work:@escaping()->Void){async(execute:work)}
  func sync<T>(flags:DispatchWorkItemFlags=[],execute work:()throws->T) rethrows->T{
    lane?.flush()
    return try (lane ?? QueueLane.main).invoke(work)
  }
  func async(group:DispatchGroup?,execute work:@escaping ()->Void){
    group?.enter()
    async{
      defer{group?.leave()}
      work()
    }
  }
  func async(group:DispatchGroup?,execute item:DispatchWorkItem){async(group:group,execute:item.perform)}
  func async(execute item: DispatchWorkItem) { async(execute: item.perform) }
  func asyncAfter(deadline: DispatchTime, execute item: DispatchWorkItem) {
    asyncAfter(deadline: deadline, execute: item.perform)
  }
  func asyncAfter(deadline: DispatchTime, execute work: @escaping () -> Void) {
    let run = scopedCallback(work)
    Timer.schedule(deadline: deadline.seconds, interval: 0) { _ in
      (lane ?? QueueLane.main).invoke(run)
    }
  }
}

// Dispatch sources use the preview clock. They never keep a suspended tab
// alive or acquire an audio/background session on the host.
enum DispatchSource {
  static func makeTimerSource(queue:DispatchQueue? = nil)->DispatchSourceTimer{DispatchSourceTimer()}
}
final class DispatchSourceTimer{
  private var alarm:Timer?
  private var handler:(()->Void)?
  private var deadline:Double?
  private var interval=0.0
  private var resumed=false
  private(set) var isCancelled=false
  deinit{alarm?.invalidate()}
  func schedule(deadline:DispatchTime,repeating interval:Double=0,leeway:DispatchTimeInterval = .nanoseconds(0)){
    self.deadline=deadline.seconds
    self.interval=interval>0 ? max(0.001,interval):0
    arm()
  }
  func schedule(deadline:DispatchTime,repeating interval:DispatchTimeInterval,leeway:DispatchTimeInterval = .nanoseconds(0)){
    schedule(deadline:deadline,repeating:interval.seconds,leeway:leeway)
  }
  func setEventHandler(handler:(()->Void)?){self.handler=handler.map(scopedCallback)}
  func resume(){guard !resumed,!isCancelled else{return};resumed=true;arm()}
  func activate(){resume()}
  func suspend(){resumed=false;alarm?.invalidate();alarm=nil}
  func cancel(){suspend();isCancelled=true;handler=nil}
  private func arm(){
    alarm?.invalidate()
    guard resumed,!isCancelled,let deadline else{return}
    alarm=Timer.schedule(deadline:deadline,interval:interval){[weak self] timer in
      guard let self,self.resumed,!self.isCancelled else{return}
      if self.interval==0{self.deadline=nil;self.alarm=nil}
      else{self.deadline=uptime()+self.interval}
      self.handler?()
    }
  }
}
private var alarms: [UInt64: Timer] = [:]
private var sequence: UInt64 = 0
final class Timer {
  fileprivate let id: UInt64
  fileprivate var due: Double
  private var block: ((Timer) -> Void)?
  let timeInterval: Double
  var isValid: Bool { block != nil }
  convenience init(){
    self.init(deadline:.infinity,interval:0){_ in}
    invalidate()
  }
  private init(deadline: Double, interval: Double, block: @escaping (Timer) -> Void) {
    sequence &+= 1
    self.id = sequence
    self.due = deadline
    self.timeInterval = interval
    self.block = block
  }
  @discardableResult fileprivate static func schedule(
    deadline: Double, interval: Double, block: @escaping (Timer) -> Void
  ) -> Timer {
    let timer = Timer(deadline: deadline, interval: interval, block: block)
    if deadline.isFinite { alarms[timer.id] = timer } else { timer.invalidate() }
    return timer
  }
  @discardableResult static func scheduledTimer(
    withTimeInterval interval: Double, repeats: Bool, block: @escaping (Timer) -> Void
  ) -> Timer {
    let seconds = max(0.001, interval)
    return schedule(deadline: uptime() + seconds, interval: repeats ? seconds : 0, block: block)
  }
  func invalidate() {
    alarms.removeValue(forKey: id)
    block = nil
  }
  func fire() {
    block?(self)
    if timeInterval == 0 { invalidate() }
  }

  @discardableResult static func scheduledTimer(
    timeInterval:Double,target:AnyObject,selector:@escaping ()->Void,userInfo:Any?,repeats:Bool
  )->Timer{
    scheduledTimer(withTimeInterval:timeInterval,repeats:repeats){ _ in selector() }
  }
  enum Scheduler {
    case main,current
    enum SchedulerTimeType {
      struct Stride:ExpressibleByIntegerLiteral,ExpressibleByFloatLiteral,Equatable {
        let duration:Double
        init(integerLiteral value:Int){duration=Double(value)}
        init(floatLiteral value:Double){duration=value}
        static func seconds(_ seconds:Double)->Self{Self(floatLiteral:seconds)}
        static func seconds(_ seconds:Int)->Self{Self(integerLiteral:seconds)}
        static func milliseconds(_ value:Int)->Self{.seconds(Double(value)*1e-3)}
        static func microseconds(_ value:Int)->Self{.seconds(Double(value)*1e-6)}
        static func nanoseconds(_ value:Int)->Self{.seconds(Double(value)*1e-9)}
      }
    }
    typealias Mode=Timer.Mode
    func add(_ timer:Timer,forMode mode:Mode){
      if timer.isValid{alarms[timer.id]=timer}
    }
  }
  enum Mode { case common, `default` }
  struct Publisher {
    let interval: Double
    func autoconnect() -> Self { self }
    func sink(receiveValue:@escaping (Date)->Void)->AnyCancellable {
      let timer=Timer.scheduledTimer(withTimeInterval:interval,repeats:true){_ in receiveValue(Date())}
      return AnyCancellable{timer.invalidate()}
    }
  }
  static func publish(every interval: Double, on: Scheduler, in mode: Mode) -> Publisher {
    Publisher(interval: interval)
  }
}

private var jobs = [() -> Void]()
// Text systems may defer an undo registration until after the input
// callback finishes. Notify once per event, outside the render retry loop.
var beforeWorkerIdle:(()->Void)?
func enqueueBrowserJob(after delay: Double, _ work: @escaping () -> Void) {
  let run = scopedCallback(work)
  if delay > 0 {
    Timer.schedule(deadline: uptime() + delay, interval: 0) { _ in jobs.append(run) }
  } else {
    jobs.append(run)
  }
}

@_cdecl("wakeup_ms") public func wakeupMs() -> Double {
  if !jobs.isEmpty { return 0 }
  guard let timer = alarms.values.min(by: { $0.due < $1.due }) else { return -1 }
  return max(0, (timer.due - uptime()) * 1000)
}
func wakeup() {
  let now = uptime()
  let due = alarms.values.filter { $0.due <= now }.sorted {
    $0.due == $1.due ? $0.id < $1.id : $0.due < $1.due
  }
  for timer in due where timer.isValid {
    let step = timer.timeInterval
    if step > 0 {
      timer.due += step * (1 + ((now - timer.due) / step).rounded(.down))
    }
    timer.fire()
  }
  // Drain ready continuations in one commit. Bound work per turn so that
  // a Task.yield() loop still leaves time for touch, paint and cancellation.
  var finished = 0
  while finished < jobs.count && finished < 64 {
    let job = jobs[finished]
    finished += 1
    job()
  }
  if finished > 0 { jobs.removeFirst(finished) }
}

private final class TimerSubscription {
  var timer: Timer?
  var receive: ((Date) -> Void)?
  func start(_ interval: Double) {
    timer?.invalidate()
    timer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] _ in
      self?.receive?(Date())
    }
  }
  func stop() {
    timer?.invalidate()
    timer = nil
  }
  deinit { stop() }
}
private struct Receiver: Primitive {
  let view: any View
  let interval: Double
  let action: (Date) -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let sub = retainObject(key) { TimerSubscription() }
    let dismiss = environmentValues.dismiss
    sub.receive = { date in withDismissal(dismiss) { action(date) } }
    view.onAppear { sub.start(interval) }.onDisappear { sub.stop() }.onChange(of: interval) {
      _, newValue in
      if sub.timer != nil { sub.start(newValue) }
    }.emit(parent, path(key, 3))
  }
}
extension View {
  func onReceive(_ publisher: Timer.Publisher, perform action: @escaping (Date) -> Void)
    -> some View
  {
    Receiver(view: self, interval: publisher.interval, action: action)
  }
}
