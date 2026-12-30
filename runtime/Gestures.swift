import struct FoundationEssentials.Date
@propertyWrapper final class GestureState<T>: Slot {
  private let state: State<T>
  fileprivate let initial: T
  init(wrappedValue: T) {
    initial = wrappedValue
    state = State(wrappedValue: wrappedValue)
  }
  var wrappedValue: T {
    get { state.wrappedValue }
    set { state.wrappedValue = newValue }
  }
  var projectedValue: GestureState<T> { self }
  func attach(_ key: UInt64) { state.attach(key) }
}
struct Transaction {
  var animation:Animation?
  var disablesAnimations=false
}
// All recognizers use logical points and share the same change/end/cancel ABI.
// Callback state lives in Swift, pointer capture and timers live in the host.
struct GestureActions<Value> {
  var change: ((Value) -> Void)?
  var end: ((Value) -> Void)?
  var update: ((Value?) -> Void)?
}
protocol Gesture {
  associatedtype Value
  var actions: GestureActions<Value> { get set }
  var descriptor: String { get }
  func value(_ event: Event) -> Value
  func receive(_ event:Event)
  func attached(to content:any View,mode:String)->PocketElement
}
extension Gesture {
  func attached(to content:any View,mode:String)->PocketElement {
    PocketElement(.gesture,descriptor+mode,content,receive)
  }
  func simultaneously<Other:Gesture>(with other:Other)->SimultaneousGesture<Self,Other>{
    SimultaneousGesture(self,other)
  }
  func onChanged(_ action: @escaping (Value) -> Void) -> Self {
    var copy = self
    copy.actions.change = action
    return copy
  }
  func onEnded(_ action: @escaping (Value) -> Void) -> Self {
    var copy = self
    copy.actions.end = action
    return copy
  }
  func updating<T>(
    _ state: GestureState<T>, body: @escaping (Value, inout T, inout Transaction) -> Void
  ) -> Self {
    var copy = self
    copy.actions.update = { value in
      var transaction = Transaction()
      if let value {
        body(value, &state.wrappedValue, &transaction)
      } else {
        state.wrappedValue = state.initial
      }
    }
    return copy
  }
  func receive(_ event: Event) {
    if event.phase == 4 || event.phase == 5 {
      if event.phase == 4 { actions.end?(value(event)) }
      actions.update?(nil)
    } else {
      let current = value(event)
      actions.update?(current)
      actions.change?(current)
    }
  }
}
struct SimultaneousGesture<First:Gesture,Second:Gesture>:Gesture {
  struct Value {
    var first:First.Value?
    var second:Second.Value?
  }
  let first:First,second:Second
  var actions=GestureActions<Value>()
  init(_ first:First,_ second:Second){self.first=first;self.second=second}
  var descriptor:String{first.descriptor}
  func value(_ event:Event)->Value{Value(first:first.value(event))}
  func attached(to content:any View,mode:String)->PocketElement {
    let gestureMode=mode==" priority" ? mode:" simultaneous"
    if actions.change==nil && actions.end==nil && actions.update==nil{
      return second.attached(to:first.attached(to:content,mode:gestureMode),mode:gestureMode)
    }
    return PocketElement(.effect,"gestures",Pair(content:content,gesture:self,mode:gestureMode))
  }
  private final class Session {
    var active=0
    var values=Value()
  }
  private struct Pair:Primitive {
    let content:any View
    let gesture:SimultaneousGesture
    let mode:String
    func emit(_ parent:UInt32,_ key:UInt64){
      let session=retainObject(key){Session()}
      func notify(_ event:Event,_ bit:Int){
        if event.phase==4 || event.phase==5{
          session.active &= ~bit
          if session.active==0{
            if event.phase==4{gesture.actions.end?(session.values)}
            gesture.actions.update?(nil)
            session.values=Value()
          }
        }else{
          session.active |= bit
          gesture.actions.update?(session.values)
          gesture.actions.change?(session.values)
        }
      }
      let a=PocketElement(.gesture,gesture.first.descriptor+mode,content){event in
        gesture.first.receive(event)
        session.values.first=gesture.first.value(event)
        notify(event,1)
      }
      PocketElement(.gesture,gesture.second.descriptor+mode,a){event in
        gesture.second.receive(event)
        session.values.second=gesture.second.value(event)
        notify(event,2)
      }.emit(parent,path(key,1))
    }
  }
}
struct DragGesture: Gesture {
  struct Value:Equatable {
    let location: CGPoint
    let startLocation: CGPoint
    let time:Date
    let velocity:CGSize
    var translation: CGSize {
      CGSize(width: location.x - startLocation.x, height: location.y - startLocation.y)
    }
    // Approximate a decelerating release in logical points. A stationary
    // finger projects exactly to the current location.
    var predictedEndLocation:CGPoint{
      CGPoint(x:location.x+velocity.width*0.499,y:location.y+velocity.height*0.499)
    }
    var predictedEndTranslation:CGSize{
      let end=predictedEndLocation
      return CGSize(width:end.x-startLocation.x,height:end.y-startLocation.y)
    }
  }
  let minimumDistance: Double
  var actions = GestureActions<Value>()
  init(minimumDistance: Double = 10,coordinateSpace:CoordinateSpace = .local) {
    self.minimumDistance = minimumDistance
  }
  var descriptor: String { "drag \(minimumDistance)" }
  func value(_ event: Event) -> Value {
    Value(
      location: CGPoint(x: event.x, y: event.y),
      startLocation: CGPoint(x: event.startX, y: event.startY),time:Date(),velocity:event.velocity)
  }
}
struct MagnificationGesture: Gesture {
  let minimumScaleDelta: Double
  var actions = GestureActions<CGFloat>()
  init(minimumScaleDelta: CGFloat = 0.01) { self.minimumScaleDelta = minimumScaleDelta }
  var descriptor: String { "zoom \(minimumScaleDelta)" }
  func value(_ event: Event) -> CGFloat { event.x }
}
struct MagnifyGesture: Gesture {
  struct Value {
    let magnification: CGFloat
    let startAnchor: UnitPoint
  }
  let minimumScaleDelta: Double
  var actions = GestureActions<Value>()
  init(minimumScaleDelta: CGFloat = 0.01) { self.minimumScaleDelta = minimumScaleDelta }
  var descriptor: String { "zoom \(minimumScaleDelta)" }
  func value(_ event: Event) -> Value {
    Value(magnification: event.x, startAnchor: UnitPoint(x: event.startX, y: event.startY))
  }
}
struct RotationGesture: Gesture {
  let minimumAngleDelta: Angle
  var actions = GestureActions<Angle>()
  init(minimumAngleDelta: Angle = .degrees(1)) { self.minimumAngleDelta = minimumAngleDelta }
  var descriptor: String { "turn \(minimumAngleDelta.radians)" }
  func value(_ event: Event) -> Angle { .radians(event.y) }
}
struct RotateGesture: Gesture {
  struct Value {
    let rotation: Angle
    let startAnchor: UnitPoint
  }
  let minimumAngleDelta: Angle
  var actions = GestureActions<Value>()
  init(minimumAngleDelta: Angle = .degrees(1)) { self.minimumAngleDelta = minimumAngleDelta }
  var descriptor: String { "turn \(minimumAngleDelta.radians)" }
  func value(_ event: Event) -> Value {
    Value(rotation: .radians(event.y), startAnchor: UnitPoint(x: event.startX, y: event.startY))
  }
}
struct LongPressGesture: Gesture {
  let minimumDuration: Double
  let maximumDistance: CGFloat
  var actions = GestureActions<Bool>()
  init(minimumDuration: Double = 0.5, maximumDistance: CGFloat = 10) {
    self.minimumDuration = minimumDuration
    self.maximumDistance = maximumDistance
  }
  var descriptor: String { "hold \(minimumDuration) \(maximumDistance)" }
  func value(_ event: Event) -> Bool { true }
}
struct GestureInputKinds:OptionSet {
  let rawValue:Int
  static let directTouch=Self(rawValue:1)
  static let indirectPointer=Self(rawValue:2)
  static let pencil=Self(rawValue:4)
  static let all:Self=[.directTouch,.indirectPointer,.pencil]
}
struct TapGesture: Gesture {
  let count: Int
  var actions = GestureActions<Void>()
  let inputKinds:GestureInputKinds
  init(count:Int=1,inputKinds:GestureInputKinds = .all){self.count=count;self.inputKinds=inputKinds}
  var descriptor: String { "tap \(count) \(inputKinds.rawValue)" }
  func value(_ event: Event) {}
}
struct SpatialTapGesture:Gesture {
  struct Value{let location:CGPoint}
  let count:Int
  var actions=GestureActions<Value>()
  init(count:Int=1,coordinateSpace:CoordinateSpace = .local){self.count=count}
  var descriptor:String{"tap \(count)"}
  func value(_ event:Event)->Value{Value(location:CGPoint(x:event.x,y:event.y))}
}
// The host chooses one winner for the whole pointer sequence. A drag that
// finishes back at its start is still a drag, never a second tap.
struct TapOrDrag:Gesture{
  enum Value{case first(SpatialTapGesture.Value),second(DragGesture.Value)}
  let tap:SpatialTapGesture
  let drag:DragGesture
  var actions=GestureActions<Value>()
  var descriptor:String{"tapDrag \(drag.minimumDistance) \(tap.count)"}
  func value(_ event:Event)->Value{
    event.phase==30 ? .first(tap.value(event)):.second(drag.value(event))
  }
  func receive(_ event:Event){
    if event.phase==30 {
      tap.receive(Event(phase:4,x:event.x,y:event.y,startX:event.startX,startY:event.startY))
    }else{drag.receive(event)}
    if event.phase>=4 {
      if event.phase != 5{actions.end?(value(event))}
      actions.update?(nil)
    }else{
      let sample=value(event)
      actions.update?(sample);actions.change?(sample)
    }
  }
}
extension SpatialTapGesture{
  func exclusively(before other:DragGesture)->TapOrDrag{TapOrDrag(tap:self,drag:other)}
}
struct PressThenDrag:Gesture {
  enum Value {
    case first(Bool)
    case second(Bool,DragGesture.Value?)
  }
  let press:LongPressGesture
  let drag:DragGesture
  var actions=GestureActions<Value>()
  var descriptor:String{"holdDrag \(press.minimumDuration) \(press.maximumDistance)"}
  func value(_ event:Event)->Value{
    let sample=drag.value(event)
    let d=sample.translation
    let started=d.width*d.width+d.height*d.height >= drag.minimumDistance*drag.minimumDistance
    return .second(true,started ? sample:nil)
  }
}
extension LongPressGesture {
  func sequenced(before drag:DragGesture)->PressThenDrag{PressThenDrag(press:self,drag:drag)}
}
extension View {
  func gesture<G: Gesture>(_ gesture: G) -> PocketElement {
    gesture.attached(to:self,mode:"")
  }
  func simultaneousGesture<G: Gesture>(_ gesture: G) -> PocketElement {
    gesture.attached(to:self,mode:" simultaneous")
  }
  func highPriorityGesture<G:Gesture>(_ gesture:G)->PocketElement{
    gesture.attached(to:self,mode:" priority")
  }
  func onLongPressGesture(
    minimumDuration: Double = 0.5, maximumDistance: CGFloat = 10,
    pressing: ((Bool) -> Void)? = nil,
    perform: @escaping () -> Void
  ) -> PocketElement {
    if let pressing {
      return PocketElement(.gesture,"press \(minimumDuration) \(maximumDistance)",self) { event in
        pressing(event.phase == 2)
        if event.phase == 4 {perform()}
      }
    }
    return gesture(
      LongPressGesture(minimumDuration: minimumDuration, maximumDistance: maximumDistance)
        .onEnded { _ in perform() })
  }
  func onLongPressGesture(
    minimumDuration:Double=0.5, maximumDistance:CGFloat=10, perform:@escaping ()->Void,
    onPressingChanged:@escaping (Bool)->Void
  )->PocketElement{
    onLongPressGesture(minimumDuration:minimumDuration,maximumDistance:maximumDistance,
                       pressing:onPressingChanged,perform:perform)
  }
  func onTapGesture(count: Int, perform: @escaping () -> Void) -> PocketElement {
    gesture(TapGesture(count: count).onEnded { _ in perform() })
  }
}
