import WASILibc

struct Glass {
  private var color:Color?
  private var active=false
  static let regular=Glass()
  static let clear=Glass(color:.clear)
  func tint(_ color:Color?)->Glass{var copy=self;copy.color=color;return copy}
  func interactive(_ enabled:Bool=true)->Glass{var copy=self;copy.active=enabled;return copy}
  fileprivate var payload:String{(color?.rawValue ?? "regular")+" "+(active ? "1":"0")}
}
enum BlendMode: String,CaseIterable {
  case normal, multiply, screen, overlay, darken, lighten, difference, destinationOut
  case softLight="soft-light",hardLight="hard-light",colorBurn="color-burn",colorDodge="color-dodge"
  case hue,saturation,color,luminosity,exclusion
  case plusLighter="plus-lighter", plusDarker="plus-darker"
}
enum SensoryFeedback: String { case error, warning, success, selection, increase, decrease, impact,alignment,levelChange }
extension SensoryFeedback {
  enum Weight { case light, medium, heavy }
  enum Flexibility { case soft, rigid, solid }
  static func impact(weight: Weight, intensity: Double = 1) -> Self { .impact }
  static func impact(flexibility: Flexibility, intensity: Double = 1) -> Self { .impact }
}
struct ContentTransition {
  enum SymbolTransition {
    case replace,automatic
    var upUp:Self {self}
    var downUp:Self {self}
  }
  static func symbolEffect(_ effect:SymbolTransition = .automatic) -> Self {.opacity}
  let value: String
  static let identity = Self(value: "identity")
  static let opacity = Self(value: "fade")
  static let interpolate = Self(value: "fade")
  static func numericText(countsDown: Bool = false) -> Self {
    Self(value: countsDown ? "number down" : "number up")
  }
  static func numericText(value: Double) -> Self {
    Self(value: "number value \(value)")
  }
}
struct BlurReplaceTransition {
  enum Configuration {case downUp,upUp}
  let configuration:Configuration
  init(configuration:Configuration = .downUp){self.configuration=configuration}
  func animation(_ timing:Animation?)->AnyTransition{AnyTransition(self).animation(timing)}
}
extension AnyTransition {
  static var blurReplace:Self{.opacity}
  init(_ transition:BlurReplaceTransition){self = .opacity}
  init(_ transition:AnyTransition){self=transition}
}
struct AnyTransition {
  fileprivate let fields: String
  fileprivate var timing: Animation?
  func animation(_ animation: Animation?) -> Self {
    var copy = self
    copy.timing = animation
    return copy
  }
  static let opacity = Self(fields: "fade")
  static let identity = Self(fields: "none")
  static let slide = Self.move(edge:.leading)
  static let scale = Self(fields: "scale")
  static func scale(_ factor: CGFloat, anchor: UnitPoint = .center) -> Self {
    scale(scale:factor,anchor:anchor)
  }
  static func scale(scale:CGFloat=0,anchor:UnitPoint = .center)->Self {
    Self(fields:"scale:\(scale):\(anchor.x):\(anchor.y)")
  }
  static func asymmetric(insertion:Self,removal:Self) -> Self {
    Self(fields: insertion.fields+" / "+removal.fields)
  }
  static func move(edge: Edge) -> Self { Self(fields: edge.rawValue) }
  static func push(from edge:Edge)->Self{
    let opposite:Edge
    switch edge{
    case .leading:opposite = .trailing
    case .trailing:opposite = .leading
    case .top:opposite = .bottom
    case .bottom:opposite = .top
    }
    return .asymmetric(insertion:.move(edge:edge).combined(with:.opacity),removal:.move(edge:opposite).combined(with:.opacity))
  }
  static func offset(x: CGFloat = 0, y: CGFloat = 0) -> Self { Self(fields:"offset:\(x):\(y)") }
  static func offset(_ amount: CGSize) -> Self { offset(x: amount.width, y: amount.height) }
  func combined(with other: Self) -> Self { Self(fields: fields+" "+other.fields) }
}
private final class FeedbackState<T> {
  var trigger: T
  var feedback:SensoryFeedback?
  var generation = 0
  init(_ trigger:T) { self.trigger = trigger }
}
private struct Feedback<T: Equatable>: Primitive {
  let content: any View
  let feedback: (T,T)->SensoryFeedback?
  let trigger: T
  func emit(_ parent: UInt32, _ key: UInt64) {
    let state = retainObject(key) { FeedbackState(trigger) }
    if state.trigger != trigger {
      let previous=state.trigger
      state.trigger = trigger
      if visibleBranch,let effect=feedback(previous,trigger) {
        state.feedback=effect
        state.generation &+= 1
      }
    }
    PocketElement(.effect,"feedback \((state.feedback ?? .selection).rawValue) \(state.generation)",content).emit(parent,key)
  }
}
extension View {
  func minimumScaleFactor(_ factor: CGFloat) -> PocketElement {
    PocketElement(.effect,"minScale \(max(0.01,min(1,factor)))",self)
  }
  func aspectRatio(contentMode: ContentMode) -> PocketElement {
    PocketElement(.effect,contentMode == .fill ? "fill" : "fit",self)
  }
  func blendMode(_ mode: BlendMode) -> PocketElement { PocketElement(.effect,"blend "+mode.rawValue,self) }
  func brightness(_ amount:Double)->PocketElement{PocketElement(.effect,"brightness \(max(-1,min(1,amount)))",self)}
  func saturation(_ amount:Double)->PocketElement{PocketElement(.effect,"saturation \(max(0,amount))",self)}
  func contrast(_ amount:Double)->PocketElement{PocketElement(.effect,"contrast \(max(0,amount))",self)}
  func compositingGroup() -> PocketElement { PocketElement(.effect,"isolate",self) }
  func luminanceToAlpha()->PocketElement{PocketElement(.effect,"luminanceToAlpha",self)}
  func glassEffect() -> PocketElement { PocketElement(.effect,"glass",self) }
  func glassEffect<S:Shape>(_ glass:Glass = .regular,in shape:S)->PocketElement {
    PocketElement(.effect,"glass "+glass.payload+" "+shape.shape,self)
  }
  func contentTransition(_ transition: ContentTransition) -> PocketElement {
    PocketElement(.effect,transition.value,self)
  }
  func transition(_ transition: AnyTransition) -> PocketElement {
    let effect = PocketElement(.effect,"transition "+transition.fields,self)
    if let timing = transition.timing { return effect.animation(timing) }
    return effect
  }
  func transition(_ transition:BlurReplaceTransition)->PocketElement {
    self.transition(AnyTransition(transition))
  }
  func sensoryFeedback<T: Equatable>(_ feedback: SensoryFeedback, trigger: T) -> some View {
    Feedback(content:self,feedback:{_,_ in feedback},trigger:trigger)
  }
  func sensoryFeedback<T:Equatable>(trigger:T,_ feedback:@escaping (T,T)->SensoryFeedback?)->some View{
    Feedback(content:self,feedback:feedback,trigger:trigger)
  }
  func sensoryFeedback<T:Equatable>(_ feedback:SensoryFeedback,trigger:T,condition:@escaping (T,T)->Bool)->some View{
    Feedback(content:self,feedback:{condition($0,$1) ? feedback:nil},trigger:trigger)
  }
  func safeAreaInset(edge: Edge, spacing: CGFloat? = nil, @ViewBuilder content: () -> Group) -> PocketElement {
    let inset = PocketElement(.effect,"inset "+edge.rawValue,content())
    let gap = spacing ?? 0
    let order = edge == .top || edge == .leading ? Group([inset,self]) : Group([self,inset])
    return edge == .top || edge == .bottom ? VStack(spacing:gap){ order } : HStack(spacing:gap){ order }
  }
}

extension CGSize {
  func applying(_ t:CGAffineTransform)->CGSize {
    CGSize(width:t.a*width+t.c*height,height:t.b*width+t.d*height)
  }
}
struct CGAffineTransform: Equatable {
  var a,b,c,d,tx,ty: CGFloat
  static let identity = Self(a:1,b:0,c:0,d:1,tx:0,ty:0)
  init(a:CGFloat,b:CGFloat,c:CGFloat,d:CGFloat,tx:CGFloat,ty:CGFloat) {
    self.a=a; self.b=b; self.c=c; self.d=d; self.tx=tx; self.ty=ty
  }
  init(translationX x: CGFloat, y: CGFloat) { self.init(a:1,b:0,c:0,d:1,tx:x,ty:y) }
  init(scaleX x: CGFloat, y: CGFloat) { self.init(a:x,b:0,c:0,d:y,tx:0,ty:0) }
  init(rotationAngle angle: CGFloat) {
    self.init(a:cos(angle),b:sin(angle),c:-sin(angle),d:cos(angle),tx:0,ty:0)
  }
}
struct ProjectionTransform {
  let transform: CGAffineTransform
  init(_ matrix: CGAffineTransform = .identity){transform=matrix}
}
protocol GeometryEffect: ViewModifier,Animatable where AnimatableData:VectorArithmetic {
  func effectValue(size: CGSize) -> ProjectionTransform
}
extension GeometryEffect {
  func body(content: Content) -> some View { Projection(effect:self,content:content) }
}

// Sample the application's GeometryEffect in Swift, once per change.
// The browser animates these transforms on the compositor between transactions.
private final class ProjectionState<Value:VectorArithmetic> {
  var size = CGSize.zero
  var lastSize = CGSize.zero
  var last:Value?
  var record = ""
}
private struct Projection<E:GeometryEffect>: Primitive {
  let effect:E
  let content:ModifierContent
  func emit(_ parent: UInt32, _ key: UInt64) {
    let state = retainObject(key) { ProjectionState<E.AnimatableData>() }
    let value = effect.animatableData
    if state.last != value || state.lastSize != state.size {
      let start = state.last ?? value
      let steps = start == value ? 0 : 36
      var sample = effect
      var record="projection"
      for i in 0...steps {
        sample.animatableData = steps == 0 ? value : start+(value-start).scaled(by:Double(i)/Double(steps))
        let m = sample.effectValue(size:state.size).transform
        record += " "+[m.a,m.b,m.c,m.d,m.tx,m.ty].map { String($0) }.joined(separator:",")
      }
      state.record=record
      state.last=value
      state.lastSize=state.size
    }
    PocketElement(.effect,state.record,content) { event in
      state.size=CGSize(width:event.x,height:event.y)
    }.emit(parent,key)
  }
}

// UIKit feedback uses the same non-physical preview cue as .sensoryFeedback.
private var pendingPulse: String?
private var pulseCount:UInt64=0
typealias SystemSoundID=UInt32
let kSystemSoundID_Vibrate:SystemSoundID=4095
func AudioServicesPlaySystemSound(_ id:SystemSoundID){pendingPulse="sound"}
func AudioServicesPlayAlertSound(_ id:SystemSoundID){pendingPulse="warning"}
class UIFeedbackGenerator {
  func prepare() {}
  fileprivate func pulse(_ value:String){pendingPulse=value}
}
final class UINotificationFeedbackGenerator:UIFeedbackGenerator {
  enum FeedbackType:String {case success,warning,error}
  func notificationOccurred(_ type:FeedbackType){pulse(type.rawValue)}
}
final class UIImpactFeedbackGenerator:UIFeedbackGenerator {
  enum FeedbackStyle:String {case light,medium,heavy,soft,rigid}
  let style:FeedbackStyle
  init(style:FeedbackStyle = .medium){self.style=style}
  func impactOccurred(intensity:CGFloat = 1){if intensity>0{pulse(style.rawValue)}}
}
final class UISelectionFeedbackGenerator:UIFeedbackGenerator {
  func selectionChanged(){pulse("selection")}
}
func emitFeedback(){
  if let name=pendingPulse{
    pendingPulse=nil
    pulseCount &+= 1
    PocketElement(.effect,"pulse \(name) \(pulseCount)").emit(0,0xf000_0000_0000_0003)
  }
}
