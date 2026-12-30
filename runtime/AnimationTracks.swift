// Type-erased tracks update only their own key paths. Each animation keeps
// a single clock so tracks of different durations stay synchronized.
protocol VectorArithmetic:AdditiveArithmetic {
  mutating func scale(by amount:Double)
  var magnitudeSquared:Double{get}
}
extension VectorArithmetic {
  func scaled(by amount:Double)->Self{var result=self;result.scale(by:amount);return result}
}
extension Double:VectorArithmetic {
  mutating func scale(by amount:Double){self *= amount}
  var magnitudeSquared:Double{self*self}
}
extension Float:VectorArithmetic {
  mutating func scale(by amount:Double){self *= Float(amount)}
  var magnitudeSquared:Double{Double(self)*Double(self)}
}
extension Angle:VectorArithmetic {
  mutating func scale(by amount:Double){self=self*amount}
  var magnitudeSquared:Double{radians*radians}
}
struct AnimatablePair<A:VectorArithmetic,B:VectorArithmetic>:VectorArithmetic {
  var first:A
  var second:B
  init(_ first:A,_ second:B){self.first=first;self.second=second}
  static var zero:Self{Self(.zero,.zero)}
  static func + (lhs:Self,rhs:Self)->Self{Self(lhs.first+rhs.first,lhs.second+rhs.second)}
  static func - (lhs:Self,rhs:Self)->Self{Self(lhs.first-rhs.first,lhs.second-rhs.second)}
  mutating func scale(by amount:Double){first.scale(by:amount);second.scale(by:amount)}
  var magnitudeSquared:Double{first.magnitudeSquared+second.magnitudeSquared}
}
struct AnimationContext<V:VectorArithmetic> {
  var environment:EnvironmentValues{environmentValues}
}
protocol CustomAnimation {
  func animate<V:VectorArithmetic>(value:V,time:Double,context:inout AnimationContext<V>)->V?
}

struct UnitCurve {
  let start,end:UnitPoint
  static func bezier(startControlPoint:UnitPoint,endControlPoint:UnitPoint)->Self{
    Self(start:startControlPoint,end:endControlPoint)
  }
  private init(_ x:Double,_ y:Double,_ u:Double,_ v:Double){
    start=UnitPoint(x:x,y:y)
    end=UnitPoint(x:u,y:v)
  }
  private init(start:UnitPoint,end:UnitPoint){self.start=start;self.end=end}
  static let linear=Self(0,0,1,1)
  static let easeIn=Self(0.42,0,1,1)
  static let easeOut=Self(0,0,0.58,1)
  static let easeInOut=Self(0.42,0,0.58,1)
  static let circularEaseIn=Self(0.55,0,1,0.45)
  static let circularEaseOut=Self(0,0.55,0.45,1)
  static let circularEaseInOut=Self(0.85,0,0.15,1)
}

struct KeyframeTrack<Root> {
  private let path:WritableKeyPath<Root,Double>
  private let frames:[ScalarKeyframe]
  let duration:Double
  init(_ path:WritableKeyPath<Root,Double>,@PocketKeyframes content:()->[ScalarKeyframe]){
    self.path=path
    frames=content()
    duration=frames.reduce(0){$0+$1.duration}
  }
  func apply(to value:inout Root,at elapsed:Double){
    var from=value[keyPath:path],time=elapsed
    for frame in frames {
      if time<frame.duration{
        value[keyPath:path]=frame.sample(from,time)
        return
      }
      time-=frame.duration
      from=frame.value
    }
    value[keyPath:path]=from
  }
}
@resultBuilder enum PocketTrackBuilder<Root>{
  static func buildExpression(_ track:KeyframeTrack<Root>)->KeyframeTrack<Root>{track}
  static func buildBlock(_ tracks:KeyframeTrack<Root>...)->[KeyframeTrack<Root>]{tracks}
}
private final class TrackPlayback<Root,T>{
  var trigger:T
  var start:Double?
  var origin,value:Root
  var tracks=[KeyframeTrack<Root>]()
  var duration=0.0
  init(_ initial:Root,_ trigger:T){
    self.trigger=trigger
    origin=initial
    value=initial
  }
}
private struct TrackAnimator<Root,Trigger:Equatable>:Primitive {
  let view:ModifierContent
  let initial:Root
  let trigger:Trigger
  let repeats:Bool?
  let content:(ModifierContent,Root)->Group
  let make:(Root)->[KeyframeTrack<Root>]
  func emit(_ parent:UInt32,_ key:UInt64){
    let playback=retainObject(key){TrackPlayback(initial,trigger)}
    let now=uptime()
    if playback.trigger != trigger || (repeats != nil && playback.start==nil){
      playback.trigger=trigger
      playback.origin=playback.value
      playback.start=now
      playback.tracks=make(playback.value)
      playback.duration=playback.tracks.map(\.duration).max() ?? 0
    }
    let length=playback.duration
    let animate=visibleBranch && !environmentValues.accessibilityReduceMotion
    var running=false
    if let start=playback.start,length.isFinite {
      let time=max(0,now-start)
      let loops=repeats==true && length>0
      running=animate && (loops || time<length)
      let position=running ? (loops ? time.truncatingRemainder(dividingBy:length):time):length
      var value=playback.origin
      for track in playback.tracks {track.apply(to:&value,at:position)}
      playback.value=value
    }
    PocketElement(.timeline,running ? "0":"-1",content(view,playback.value)).emit(parent,key)
  }
}
extension View {
  func keyframeAnimator<Value>(initialValue:Value,repeating:Bool=true,
    @ViewBuilder content:@escaping (ModifierContent,Value)->Group,
    @PocketTrackBuilder<Value> keyframes:@escaping (Value)->[KeyframeTrack<Value>])->some View{
    TrackAnimator(view:ModifierContent(view:self),initial:initialValue,trigger:false,repeats:repeating,content:content,make:keyframes)
  }
  func keyframeAnimator<Value,Trigger:Equatable>(initialValue:Value,trigger:Trigger,
    @ViewBuilder content:@escaping (ModifierContent,Value)->Group,
    @PocketTrackBuilder<Value> keyframes:@escaping (Value)->[KeyframeTrack<Value>])->some View{
    TrackAnimator(view:ModifierContent(view:self),initial:initialValue,trigger:trigger,repeats:nil,content:content,make:keyframes)
  }
}
