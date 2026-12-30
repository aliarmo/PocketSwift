import struct FoundationEssentials.Date

struct ProgressViewStyleConfiguration {
  let fractionCompleted:Double?
  fileprivate let base:PocketElement
}
@MainActor @preconcurrency protocol ProgressViewStyle {
  associatedtype Body:View
  typealias Configuration=ProgressViewStyleConfiguration
  @ViewBuilder func makeBody(configuration:Configuration)->Body
}
private typealias ProgressRenderer=(ProgressViewStyleConfiguration)->any View
private var progressRenderer:ProgressRenderer?
private struct ProgressScope:Primitive {
  let content:any View
  let render:ProgressRenderer?
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=progressRenderer
    progressRenderer=render
    defer{progressRenderer=previous}
    content.emit(parent,path(key,0x9711))
  }
}
func styledProgress(_ base:PocketElement,_ parent:UInt32,_ key:UInt64)->Bool{
  guard let render=progressRenderer else{return false}
  progressRenderer=nil
  defer{progressRenderer=render}
  let fields=base.value.split(separator:" ").compactMap{Double($0)}
  var fraction:Double?
  if fields.count==2,fields[1]>0 {fraction=max(0,min(1,fields[0]/fields[1]))}
  render(ProgressViewStyleConfiguration(fractionCompleted:fraction,base:base)).emit(parent,key)
  return true
}
extension View {
  func progressViewStyle<S:ProgressViewStyle>(_ style:S)->some View {
    let renderer:ProgressRenderer?=(style as? LinearProgressViewStyle).map{$0.tint==nil} == true ? nil:{style.makeBody(configuration:$0)}
    return ProgressScope(content:self,render:renderer)
  }
}
func ProgressView(_ configuration:ProgressViewStyleConfiguration)->PocketElement{configuration.base}
func ProgressView<V:BinaryFloatingPoint>(_ title:String,value:V?,total:V=1)->PocketElement{
  ProgressView(value:value,total:total){Text(title)}
}
func ProgressView<V:BinaryFloatingPoint>(value:V?,total:V=1,@ViewBuilder label:()->Group,
                  @ViewBuilder currentValueLabel:()->Group)->PocketElement {
  VStack(alignment:.leading,spacing:0){
    ProgressView(value:value,total:total,label:label)
    currentValueLabel()
  }
}
func ProgressView<V:BinaryFloatingPoint>(value:V?,total:V=1,@ViewBuilder label:()->Group)->PocketElement {
  VStack(alignment:.leading,spacing:6){
    label()
    if let value {ProgressView(value:Double(value),total:Double(total))}
    else {ProgressView()}
  }
}
private func styledInterval(_ timerInterval:ClosedRange<Date>,_ countsDown:Bool)->TimelineView{
  let total=max(0.001,timerInterval.upperBound.timeIntervalSince(timerInterval.lowerBound))
  return TimelineView(.periodic(from:.now,by:min(1,max(0.05,total/240)))){
    let elapsed=max(0,min(total,$0.date.timeIntervalSince(timerInterval.lowerBound)))
    ProgressView(value:countsDown ? total-elapsed:elapsed,total:total)
  }
}

func ProgressView(@ViewBuilder label:()->Group)->PocketElement{
  VStack{ProgressView();label()}
}
struct LinearProgressViewStyle:ProgressViewStyle{
  var tint:Color?=nil
  func makeBody(configuration:Configuration)->some View{
    if let tint{ProgressView(configuration).tint(tint)}
    else{ProgressView(configuration)}
  }
}
struct CircularProgressViewStyle:ProgressViewStyle{
  var tint:Color?=nil
  func makeBody(configuration:Configuration)->some View{
    if let tint{ProgressView(configuration).tint(tint)}
    else{ProgressView(configuration)}
  }
}
extension ProgressViewStyle where Self==CircularProgressViewStyle{
  static var circular:Self{Self()}
}
extension ProgressViewStyle where Self==LinearProgressViewStyle {
  static var linear:Self{Self()}
  static var automatic:Self{Self()}
}

// The host updates built-in clocks in place. Avoid a WebAssembly render,
// Swift allocations and a scene diff for every fraction of a second.
private func intervalRecord(_ dates:ClosedRange<Date>,_ down:Bool,_ mode:String,pause:Date?=nil)->String{
  "interval \(mode) \(dates.lowerBound.timeIntervalSince1970),\(dates.upperBound.timeIntervalSince1970),\(down ? 1:0),\(pause.map{String($0.timeIntervalSince1970)} ?? "")"
}
private struct DateProgress:Primitive {
  let interval:ClosedRange<Date>
  let down:Bool
  func emit(_ parent:UInt32,_ key:UInt64){
    // A custom style can turn the value into text, a path or any other
    // view. Only that case needs to reevaluate makeBody on the Swift side.
    if progressRenderer != nil {
      styledInterval(interval,down).emit(parent,key)
    }else{
      let total=max(0.001,interval.upperBound.timeIntervalSince(interval.lowerBound))
      let elapsed=min(total,max(0,Date.now.timeIntervalSince(interval.lowerBound)))
      let bar=ProgressView(value:down ? total-elapsed:elapsed,total:total)
      PocketElement(.effect,intervalRecord(interval,down,"bar"),bar).emit(parent,key)
    }
  }
}
func ProgressView(timerInterval:ClosedRange<Date>,countsDown:Bool=true)->some View{
  DateProgress(interval:timerInterval,down:countsDown)
}
func ProgressView(timerInterval:ClosedRange<Date>,countsDown:Bool=true,
                  @ViewBuilder label:()->Group,@ViewBuilder currentValueLabel:()->Group={Group([])})->some View{
  VStack(alignment:.leading,spacing:0){
    label()
    DateProgress(interval:timerInterval,down:countsDown)
    currentValueLabel()
  }
}
extension PocketElement {
  init(timerInterval:ClosedRange<Date>,pauseTime:Date?=nil,countsDown:Bool=true,showsHours:Bool=true){
    let mode=showsHours ? "clock" : "minutes"
    self.init(.effect,intervalRecord(timerInterval,countsDown,mode,pause:pauseTime),Text(verbatim:"0:00"))
  }
}
extension View {
  func tint(_ gradient:LinearGradient)->PocketElement{
    PocketElement(.effect,"tintGradient "+gradient.value,self)
  }
}
