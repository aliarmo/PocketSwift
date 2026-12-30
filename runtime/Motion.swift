import WASILibc

// An explicit transaction describes a single commit. .animation(_:value:)
// carries its transaction on the subtree that observed the value change.
struct Animation {
  fileprivate var seconds: Double
  fileprivate var curve: Int
  private var response: Double = 0
  private var damping: Double = 1
  private var latency: Double = 0
  private var iterations: Int = 1
  private var autoreverses = false
  private var controlPoints:[Double] = []

  static var `default`: Self { .easeInOut(duration: 0.35) }
  static var linear: Self { .linear() }
  static var easeIn: Self { .easeIn() }
  static var easeOut: Self { .easeOut() }
  static var easeInOut: Self { .easeInOut() }
  static func easeInOut(duration: Double = 0.35) -> Self { Self(seconds: duration, curve: 0) }
  static func linear(duration: Double = 0.35) -> Self { Self(seconds: duration, curve: 1) }
  static func easeIn(duration: Double = 0.35) -> Self { Self(seconds: duration, curve: 2) }
  static func easeOut(duration: Double = 0.35) -> Self { Self(seconds: duration, curve: 3) }
  static func timingCurve(_ x1:Double,_ y1:Double,_ x2:Double,_ y2:Double,duration:Double=0.35)->Self{
    Self(seconds:duration,curve:5,controlPoints:[x1,y1,x2,y2])
  }
  static func timingCurve(_ curve:UnitCurve,duration:Double=0.35)->Self{
    .timingCurve(curve.start.x,curve.start.y,curve.end.x,curve.end.y,duration:duration)
  }
  static func spring(_ spring:Spring,blendDuration:Double=0)->Self{
    .spring(duration:spring.duration,bounce:spring.bounce,blendDuration:blendDuration)
  }
  static var spring: Self { .spring() }
  static func interactiveSpring(response:Double=0.15,dampingFraction:Double=0.86,blendDuration:Double=0.25)->Self{
    .spring(response:response,dampingFraction:dampingFraction,blendDuration:blendDuration)
  }
  static func interpolatingSpring(
    mass:Double=1,stiffness:Double,damping:Double,initialVelocity:Double=0
  )->Self{
    guard mass>0,stiffness>0 else{return .spring}
    return .spring(response:2 * Double.pi * sqrt(mass/stiffness),
      dampingFraction:max(0,damping)/(2 * sqrt(mass*stiffness)))
  }
  static func spring(
    response: Double = 0.55, dampingFraction: Double = 0.825, blendDuration: Double = 0
  ) -> Self {
    let duration = response * max(1, 1.25 / max(0.12, dampingFraction))
    return Self(seconds: duration, curve: 4, response: response, damping: dampingFraction)
  }
  static func spring(duration: Double, bounce: Double = 0, blendDuration: Double = 0) -> Self {
    let damping = max(0.12, 1 - bounce)
    return Self(
      seconds: duration, curve: 4, response: duration * min(0.7, damping * 0.8), damping: damping)
  }
  static var snappy: Self { .snappy() }
  static var smooth: Self { .smooth() }
  static var bouncy: Self { .bouncy() }
  static func snappy(duration: Double = 0.5, extraBounce: Double = 0) -> Self {
    .spring(duration: duration, bounce: 0.15 + extraBounce)
  }
  static func smooth(duration: Double = 0.5, extraBounce: Double = 0) -> Self {
    .spring(duration: duration, bounce: extraBounce)
  }
  static func bouncy(duration: Double = 0.5, extraBounce: Double = 0) -> Self {
    .spring(duration: duration, bounce: 0.35 + extraBounce)
  }
  func delay(_ delay: Double) -> Self {
    var copy = self
    copy.latency += delay
    return copy
  }
  func speed(_ speed: Double) -> Self {
    var copy = self
    let divisor = max(speed, 0.001)
    copy.seconds /= divisor
    copy.response /= divisor
    copy.latency /= divisor
    return copy
  }
  func repeatCount(_ count: Int, autoreverses: Bool = true) -> Self {
    var copy = self
    copy.iterations = max(0, count)
    copy.autoreverses = autoreverses
    return copy
  }
  func repeatForever(autoreverses: Bool = true) -> Self {
    var copy = repeatCount(1, autoreverses: autoreverses)
    copy.iterations = -1
    return copy
  }
  fileprivate var fields: [Double] {
    [
      seconds * 1000, Double(curve), response * 1000, damping, latency * 1000, Double(iterations),
      autoreverses ? 1 : 0,
    ]+controlPoints
  }
}
extension Animation {
  // A custom Swift curve is evaluated once per transaction. The browser can
  // then interpolate it on the compositor without a Swift call every frame.
  init<A:CustomAnimation>(_ animation:A){
    var context=AnimationContext<Double>()
    var samples=[Double]()
    var elapsed=0.0
    // SwiftUI finishes when animate returns nil. Limit a nonterminating
    // curve to a minute and cap the number of calls into application code.
    while elapsed<60,samples.count<960 {
      guard let v=animation.animate(value:1.0,time:elapsed,context:&context),v.isFinite else{break}
      samples.append(min(1000,max(-1000,v)))
      elapsed+=elapsed<5 ? 1.0/60:0.1
    }
    samples.append(1)
    let values=(0...96).map { i -> Double in
      let t=elapsed*Double(i)/96
      let index=t<=5 ? t*60:300+(t-5)*10
      let position=min(index,Double(samples.count-1))
      let low=Int(position),high=min(low+1,samples.count-1)
      return samples[low]+(position-Double(low))*(samples[high]-samples[low])
    }
    self.init(seconds:elapsed,curve:6,controlPoints:values)
  }
}

var transaction: Animation?
private func currentTransaction()->Transaction{Transaction(animation:transaction)}
@discardableResult func withTransaction<R>(_ value:Transaction,_ body:()throws->R) rethrows->R{
  transaction = value.disablesAnimations || !UIView.areAnimationsEnabled ? nil:value.animation
  return try body()
}
extension View {
  func transaction(_ change:(inout Transaction)->Void)->PocketElement{
    var value=currentTransaction()
    change(&value)
    return animation(value.disablesAnimations ? nil:value.animation)
  }
}
private var motionFields = [Double]()
@_cdecl("animation_ms") public func animationMs() -> Double { (transaction?.seconds ?? 0) * 1000 }
@_cdecl("motion_ptr") public func motionPtr() -> UInt32 {
  guard let transaction else { return 0 }
  motionFields = transaction.fields
  return motionFields.withUnsafeBufferPointer { UInt32(UInt(bitPattern: $0.baseAddress)) }
}
@discardableResult func withAnimation<R>(_ animation: Animation? = .default, _ body: () -> R) -> R {
  transaction = UIView.areAnimationsEnabled ? animation : nil
  return body()
}
enum AnimationCompletionCriteria {case logicallyComplete,removed}
@discardableResult func withAnimation<R>(_ animation:Animation? = .default,
  completionCriteria:AnimationCompletionCriteria = .logicallyComplete,_ body:()->R,
  completion:@escaping ()->Void)->R{
  let result=withAnimation(animation,body)
  let wait=environmentValues.accessibilityReduceMotion ? 0:(transaction?.completionDelay ?? 0)
  DispatchQueue.main.asyncAfter(deadline:.now()+wait,execute:completion)
  return result
}
private extension Animation{
  var completionDelay:Double{
    max(0,latency+seconds*Double(max(1,iterations))*(autoreverses ? 2:1))
  }
}
private final class ObservedMotion<Value> {
  var previous: Value
  var generation: UInt64 = 0
  var record = ""
  init(_ value: Value) { previous = value }
}
private struct Animated<Value: Equatable>: Primitive {
  let content: any View
  let animation: Animation?
  let value: Value
  func emit(_ parent: UInt32, _ key: UInt64) {
    let last = retainObject(key) { ObservedMotion(value) }
    if last.previous != value {
      last.previous = value
      last.generation &+= 1
      let info = (UIView.areAnimationsEnabled ? animation : nil)?.fields.map { String($0) }.joined(separator: " ") ?? "0"
      last.record = "\(last.generation) " + info
    }
    PocketElement(.motion, last.record, content).emit(parent, path(key, 4))
  }
}
extension View {
  func animation(_ animation: Animation?) -> PocketElement {
    let timing = animation?.fields.map{String($0)}.joined(separator:" ") ?? "0"
    return PocketElement(.motion,"always "+timing,self)
  }
  func animation<Value: Equatable>(_ animation: Animation?, value: Value) -> some View {
    Animated(content: self, animation: animation, value: value)
  }
}
@propertyWrapper final class Namespace:Slot {
  struct ID:Hashable {fileprivate let value:UInt64}
  private(set) var wrappedValue=ID(value:0)
  func attach(_ key:UInt64){wrappedValue=ID(value:key)}
}
struct MatchedGeometryProperties:OptionSet {
  let rawValue:Int
  static let position=Self(rawValue:1),size=Self(rawValue:2)
  static let frame:Self=[.position,.size]
}
extension View {
  func matchedGeometryEffect<ID:Hashable>(id:ID,in namespace:Namespace.ID,
    properties:MatchedGeometryProperties = .frame,anchor:UnitPoint = .center,isSource:Bool=true)->PocketElement {
    PocketElement(.effect,"matched \(namespace.value)-\(stableHash(id)) \(properties.rawValue) \(anchor.x) \(anchor.y) \(isSource ? 1:0)",self)
  }
  func labelsHidden()->PocketElement { PocketElement(.effect,"hideLabels",self) }
}

// Sample scalar keyframes only while a triggered sequence is active. Keep
// the content identity stable across idle, running and completed frames.
struct Spring {
  let duration:Double
  let bounce:Double
  init(duration:Double=0.5,bounce:Double=0){self.duration=max(0,duration);self.bounce=bounce}
  static let bouncy=Self(bounce:0.3),smooth=Self(),snappy=Self(bounce:0.15)
  static func bouncy(duration:Double=0.5,extraBounce:Double=0)->Self{Self(duration:duration,bounce:0.3+extraBounce)}
  static func smooth(duration:Double=0.5,extraBounce:Double=0)->Self{Self(duration:duration,bounce:extraBounce)}
  static func snappy(duration:Double=0.5,extraBounce:Double=0)->Self{Self(duration:duration,bounce:0.15+extraBounce)}
}
struct ScalarKeyframe{
  let value,duration:Double
  var spring:Spring?
  var cubic:(Double,Double)?
  func sample(_ from:Double,_ time:Double)->Double{
    let t=max(0,min(1,time/duration))
    if let (start,end)=cubic{
      let u=1-t
      return from+(value-from)*t*t*(3-2*t)+duration*t*u*(u*start-t*end)
    }
    guard let spring else{return from+(value-from)*t}
    let z=min(1,max(0.1,1-spring.bounce))
    let x=t*8/z
    let w=sqrt(max(0,1-z*z))
    // Unit step response of a damped spring with zero initial velocity.
    let position=1-exp(-z*x)*(w<0.00001 ? 1+x:cos(w*x)+z/w*sin(w*x))
    return from+(value-from)*position
  }
}
func LinearKeyframe(_ value:Double,duration:Double)->ScalarKeyframe{
  ScalarKeyframe(value:value,duration:max(0,duration))
}
func CubicKeyframe(_ value:Double,duration:Double,startVelocity:Double?=nil,endVelocity:Double?=nil)->ScalarKeyframe{
  ScalarKeyframe(value:value,duration:max(0,duration),cubic:(startVelocity ?? 0,endVelocity ?? 0))
}
func SpringKeyframe(_ value:Double,duration:Double?=nil,spring:Spring = .smooth)->ScalarKeyframe{
  ScalarKeyframe(value:value,duration:max(0,duration ?? spring.duration),spring:spring)
}
func MoveKeyframe(_ value:Double)->ScalarKeyframe{LinearKeyframe(value,duration:0)}
@resultBuilder enum PocketKeyframes{
  static func buildBlock(_ frames:ScalarKeyframe...)->[ScalarKeyframe]{frames}
}
private final class KeyframePlayback<Trigger>{
  var trigger:Trigger
  var value:Double
  var frames:[ScalarKeyframe]=[]
  var index=0
  var start=0.0
  var from=0.0
  init(_ trigger:Trigger,_ value:Double){self.trigger=trigger;self.value=value}
}
private struct ScalarAnimator<Trigger:Equatable>:Primitive{
  let content:ModifierContent
  let initial:Double
  let trigger:Trigger
  let transform:(ModifierContent,Double)->Group
  let make:(Double)->[ScalarKeyframe]
  func emit(_ parent:UInt32,_ key:UInt64){
    let playback=retainObject(key){KeyframePlayback(trigger,initial)}
    if playback.trigger != trigger{
      playback.trigger=trigger
      playback.from=playback.value
      playback.start=uptime()
      playback.frames=make(playback.value)
      playback.index=0
    }
    if playback.index<playback.frames.count{
      let now=uptime()
      while playback.index<playback.frames.count{
        let frame=playback.frames[playback.index]
        let elapsed=now-playback.start
        if visibleBranch && !environmentValues.accessibilityReduceMotion && elapsed<frame.duration{
          playback.value=frame.sample(playback.from,elapsed)
          break
        }
        playback.value=frame.value
        playback.from=frame.value
        playback.start+=frame.duration
        playback.index+=1
      }
    }
    let running=playback.index<playback.frames.count
    PocketElement(.timeline,running ? "0":"-1",transform(content,playback.value)).emit(parent,key)
  }
}
extension View{
  func keyframeAnimator<T:Equatable>(initialValue:Double,trigger:T,
    @ViewBuilder content:@escaping (ModifierContent,Double)->Group,
    @PocketKeyframes keyframes:@escaping (Double)->[ScalarKeyframe])->some View{
    ScalarAnimator(content:ModifierContent(view:self),initial:initialValue,trigger:trigger,transform:content,make:keyframes)
  }
}

// Reuse the preview's cancellable task scheduler. A hidden page does not
// keep advancing its phases or force a display-rate Swift render.
struct PhaseAnimator<Phase:Equatable>:View {
  private let phases:[Phase]
  private let content:(Phase)->Group
  private let animation:(Phase)->Animation?
  @State private var index=0
  @Environment(\.accessibilityReduceMotion) private var reduced
  init<S:Sequence>(_ phases:S,@ViewBuilder content:@escaping (Phase)->Group,
    animation:@escaping (Phase)->Animation?={_ in .default}) where S.Element==Phase {
    self.phases=Array(phases)
    self.content=content
    self.animation=animation
  }
  var body:some View {
    if !phases.isEmpty {
      content(phases[reduced ? 0:index%phases.count]).task(id:reduced) {
        guard !reduced, phases.count>1 else{return}
        while !Task.isCancelled {
          let delay=max(0.05,min(60,animation(phases[index%phases.count])?.seconds ?? 0.35))
          do {try await Task.sleep(nanoseconds:UInt64(delay*1_000_000_000))} catch{return}
          if Task.isCancelled{return}
          let next=(index+1)%phases.count
          withAnimation(animation(phases[next])){index=next}
        }
      }
    }
  }
}
