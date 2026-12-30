#sourceLocation(file:"PocketSwift+Charts.swift",line:1)
// Mark values, labels, dates and the user's aggregates stay in Swift.
// The host receives only the final data points for each chart.
protocol Plottable: Hashable {}
extension String: Plottable {}
extension Int: Plottable {}
extension Int8: Plottable {}
extension Int16: Plottable {}
extension Int32: Plottable {}
extension Int64: Plottable {}
extension UInt: Plottable {}
extension UInt8: Plottable {}
extension UInt16: Plottable {}
extension UInt32: Plottable {}
extension UInt64: Plottable {}
extension Float: Plottable {}
extension Double: Plottable {}
extension Date: Plottable {}
extension Decimal: Plottable {}
// Preserve the caller's concrete type in stored mark properties. Erase it
// only at the mark boundary so independent X/Y and series types can mix.
protocol PocketPlotValue {
  var name:String{get}
  var raw:String{get}
  var date:Date?{get}
  var number:Double?{get}
  var interval:Double?{get}
  var source:Any{get}
}
struct PlottableValue<Value:Plottable>:PocketPlotValue {
  let name:String
  let raw:String
  let value:Value
  var date:Date?
  var number:Double?
  var interval:Double?
  var source:Any{value}
}
extension PocketPlotValue {
  static func value<T:Plottable>(_ name:String,_ value:T)->Self where Self==PlottableValue<T>{
    let number:Double?
    switch value {
    case let v as Double:number=v
    case let v as Int:number=Double(v)
    case let v as Float:number=Double(v)
    case let v as any BinaryInteger:number=Double(v)
    case let v as Decimal:number=NSDecimalNumber(decimal:v).doubleValue
    case let v as Date:return Self(name:name,raw:v.formatted(date:.abbreviated,time:.omitted),value:value,date:v)
    default:number=nil
    }
    return Self(name:name,raw:String(describing:value),value:value,number:number)
  }
  static func value(_ name:String,_ date:Date)->Self where Self==PlottableValue<Date>{
    Self(name:name,raw:date.formatted(date:.abbreviated,time:.omitted),value:date,date:date)
  }
  static func value(_ name:String,_ date:Date,unit:Calendar.Component,calendar:Calendar = .current)->Self where Self==PlottableValue<Date>{
    if let bin=calendar.dateInterval(of:unit,for:date),bin.duration>0 {
      return Self(name:name,raw:bin.start.formatted(date:.abbreviated,time:.omitted),value:date,
                  date:bin.start,interval:bin.duration)
    }
    return .value(name,date)
  }
}
enum MarkDimension:ExpressibleByIntegerLiteral,ExpressibleByFloatLiteral {
  case automatic,ratio(CGFloat),fixed(CGFloat)
  init(integerLiteral value:Int){self = .fixed(Double(value))}
  init(floatLiteral value:Double){self = .fixed(value)}
}
struct NumberBins<T:BinaryFloatingPoint> {
  let thresholds:[T]
  init(range:ClosedRange<T>,count:Int){
    let n=max(1,min(65536,count))
    let step=(range.upperBound-range.lowerBound)/T(n)
    thresholds=(0...n).map{range.lowerBound+step*T($0)}
  }
  func index(for value:T)->Int{
    var lo=0,hi=thresholds.count-1
    while hi-lo>1{
      let mid=(hi+lo)/2
      if thresholds[mid]<=value{lo=mid}else{hi=mid}
    }
    return lo
  }
}
enum BasicChartSymbolShape:String {case circle,square,triangle,diamond,plus,cross,pentagon,asterisk}
protocol ChartSymbolShape:Shape {var perceptualUnitRect:CGRect{get}}
extension ChartSymbolShape {var perceptualUnitRect:CGRect{CGRect(x:0,y:0,width:1,height:1)}}
struct AnnotationOverflowResolution {
  enum Boundary {case chart,plot}
  enum Strategy {case disabled,fit(to:Boundary)}
  var x:Strategy = .disabled
  var y:Strategy = .disabled
}
enum ChartScrollTargetBehavior {
  enum Major {case matching(DateComponents)}
  case valueAligned(matching:DateComponents,majorAlignment:Major?=nil)
}
enum AxisMarkPosition:String { case automatic,leading,trailing,top,bottom }
struct DateBins {
  let thresholds:[Date]
  init(unit:Calendar.Component,by:Int=1,range:ClosedRange<Date>,calendar:Calendar = .current) {
    var next=calendar.dateInterval(of:unit,for:range.lowerBound)?.start ?? range.lowerBound
    var dates:[Date]=[]
    while next<=range.upperBound && dates.count<4096 {
      dates.append(next)
      guard let later=calendar.date(byAdding:unit,value:max(1,by),to:next), later>next else {break}
      next=later
    }
    thresholds=dates
  }
}
struct AxisMarkValues {
  var desiredCount:Int?
  var minimumStride:Double?
  var component:Calendar.Component?
  var stride:Int=1
  var explicit:[Any]?
  var roundLowerBound=true
  var roundUpperBound=true
  static let automatic=Self()
  static func automatic(minimumStride:Double?=nil,desiredCount:Int?=nil,roundLowerBound:Bool=true,roundUpperBound:Bool=true)->Self {
    Self(desiredCount:desiredCount,minimumStride:minimumStride,roundLowerBound:roundLowerBound,roundUpperBound:roundUpperBound)
  }
  static func stride(by component:Calendar.Component,count:Int=1)->Self { Self(component:component,stride:max(1,count)) }
  static func stride(by stride:Double)->Self {Self(minimumStride:stride)}
}
struct AxisValue {
  fileprivate var value:Any
  var index:Int
  var count:Int
  func `as`<T>(_ type:T.Type)->T? {
    if let v=value as? T {return v}
    if let v=value as? Double,T.self==Int.self{return Int(exactly:v.rounded(.towardZero)) as? T}
    if let v=value as? Int,T.self==Double.self{return Double(v) as? T}
    return nil
  }
}
enum AxisValueLabelCollisionResolution {case automatic,greedy(priority:Double)}
struct PocketAxisItem {
  enum Content {case grid,tick,label(Date.FormatStyle?),custom(Group),integer(IntegerFormatStyle<Int>),percent(Decimal.FormatStyle.Percent)}
  var content:Content
  var style:String?
  var tint:String?
  var dash:[Double]?
  var dx:Double=0,dy:Double=0
  var centered:Bool?
  init(_ content:Content){self.content=content}
  func font(_ font:Font)->Self {
    var copy=self
    if case .custom(let group)=content {copy.content = .custom(Group([group.font(font)]))}
    copy.style=Text("").font(font).value
    return copy
  }
  func foregroundStyle(_ color:Color)->Self{
    var copy=self
    copy.tint=color.rawValue
    if case .custom(let group)=content{copy.content = .custom(Group([group.foregroundStyle(color)]))}
    return copy
  }
  func offset(x:CGFloat=0,y:CGFloat=0)->Self{
    var copy=self
    copy.dx=x;copy.dy=y
    if case .custom(let group)=content{copy.content = .custom(Group([group.offset(x:x,y:y)]))}
    return copy
  }
}
func AxisGridLine(stroke:StrokeStyle?=nil) -> PocketAxisItem {
  var item=PocketAxisItem(.grid)
  item.dash=stroke?.dash
  return item
}
func AxisTick(stroke:StrokeStyle?=nil) -> PocketAxisItem {
  var item=PocketAxisItem(.tick)
  item.dash=stroke?.dash
  return item
}
func AxisValueLabel(format:Date.FormatStyle?=nil,centered:Bool?=nil) -> PocketAxisItem {
  var value=PocketAxisItem(.label(format))
  value.centered=centered
  return value
}
func AxisValueLabel(format:IntegerFormatStyle<Int>)->PocketAxisItem{PocketAxisItem(.integer(format))}
func AxisValueLabel(format:Decimal.FormatStyle.Percent)->PocketAxisItem{PocketAxisItem(.percent(format))}
func AxisValueLabel(_ label:String,anchor:UnitPoint?=nil) -> PocketAxisItem { PocketAxisItem(.custom(Group([Text(label)]))) }
func AxisValueLabel(collisionResolution:AxisValueLabelCollisionResolution = .automatic,@ViewBuilder content:()->Group)->PocketAxisItem{
  PocketAxisItem(.custom(content()))
}
@resultBuilder enum AxisBuilder {
  static func buildExpression(_ item:PocketAxisItem)->[PocketAxisItem]{[item]}
  static func buildBlock(_ items:[PocketAxisItem]...)->[PocketAxisItem]{items.flatMap{$0}}
  static func buildOptional(_ item:[PocketAxisItem]?)->[PocketAxisItem]{item ?? []}
  static func buildEither(first:[PocketAxisItem])->[PocketAxisItem]{first}
  static func buildEither(second:[PocketAxisItem])->[PocketAxisItem]{second}
}
@resultBuilder enum PocketAxisMarksBuilder {
  static func buildExpression(_ mark:AxisMarks)->[AxisMarks]{[mark]}
  static func buildBlock(_ groups:[AxisMarks]...)->[AxisMarks]{groups.flatMap{$0}}
  static func buildOptional(_ marks:[AxisMarks]?)->[AxisMarks]{marks ?? []}
  static func buildEither(first:[AxisMarks])->[AxisMarks]{first}
  static func buildEither(second:[AxisMarks])->[AxisMarks]{second}
  static func buildArray(_ rows:[[AxisMarks]])->[AxisMarks]{rows.flatMap{$0}}
}
enum AxisMarkPreset {case automatic,aligned,extended,inset}
struct AxisMarks {
  var preset:AxisMarkPreset
  private var factory:((AxisValue)->[PocketAxisItem])?
  var position:AxisMarkPosition
  var items:[PocketAxisItem]
  var values:AxisMarkValues
  init(preset:AxisMarkPreset = .automatic,position:AxisMarkPosition = .automatic,values:AxisMarkValues = .automatic) {
    self.preset=preset;self.position=position;self.values=values;items=[AxisGridLine(),AxisValueLabel()]
  }
  init(preset:AxisMarkPreset = .automatic,position:AxisMarkPosition = .automatic,values:AxisMarkValues = .automatic,@AxisBuilder content:()->[PocketAxisItem]) {
    self.preset=preset;self.position=position;self.values=values;items=content()
  }
  init(preset:AxisMarkPreset = .automatic,position:AxisMarkPosition = .automatic,values:AxisMarkValues = .automatic,@AxisBuilder content:@escaping (AxisValue)->[PocketAxisItem]) {
    self.preset=preset;self.position=position;self.values=values;items=[]
    factory=content
  }
  init<T:Plottable>(position:AxisMarkPosition = .automatic,values:[T],@AxisBuilder content:@escaping (AxisValue)->[PocketAxisItem]) {
    self.init(position:position,values:AxisMarkValues(explicit:values),content:content)
  }
  init<T:Plottable>(preset:AxisMarkPreset = .automatic,position:AxisMarkPosition = .automatic,values:[T]){
    self.init(preset:preset,position:position,values:AxisMarkValues(explicit:values))
  }
  // Some applications force-cast axis values or index their own records.
  // Only evaluate their result builder with a real, typed tick.
  func resolve(_ value:Any,index:Int,count:Int)->Self {
    var copy=self
    if let factory {copy.items=factory(AxisValue(value:value,index:index,count:count))}
    return copy
  }
  var dynamic:Bool{factory != nil || custom != nil}
  var custom:Group? {
    for item in items {if case .custom(let group)=item.content{return group}}
    return nil
  }
  var font:String?{items.compactMap(\.style).first}
  var line:PocketAxisItem?{items.first{if case .grid=$0.content{return true};return false}}
  var caption:PocketAxisItem?{items.first{if case .label=$0.content{return true};return false}}
  func label(_ value:Any)->String?{
    for item in items {
      switch item.content {
      case .custom(let group):return chartText(group)
      case .label(let style):
        if let time=value as? Date,let style {return time.formatted(style)}
        return nil
      case .integer(let format):
        if let number=value as? Double,let n=Int(exactly:number.rounded()) {return n.formatted(format)}
      case .percent(let format):
        if let number=value as? Double {return format.format(Decimal(number))}
      default:break
      }
    }
    return ""
  }
  var grid:Bool {line != nil}
  var dateFormat:Date.FormatStyle? {
    for item in items {if case .label(let f)=item.content{return f}}
    return nil
  }
}

private struct PocketPoint:Encodable {
  var kind,x,y,measure:String
  var caption:String?
  var value:Double
  var start=Color.accentColor.rawValue
  var end:String?
  var label:String?
  var readout:String?
  var hole:Double=0
  var gap:Double=0
  var series,group,annotation,curve:String?
  var timestamp,interval,radius,opacity,stroke,size,outer:Double?
  var dash:[Double]?
  var base,until,width:Double?
  var widthRatio,baseOffset,endOffset:Double?
  var axisInk:String?
  var oppositeCaption:String?
  var axisDX,axisDY:Double?
  var verticalRule:Bool?
  var layer:Double?
  var identifier:String?
  var hidden:Bool?
  var abscissa,scaleValue,dx:Double?
  var yCategory:String?
  var barHeight,barRatio:Double?
  var stacking:String?
  var ring:Double?
  var vector:[UInt32]?
  var stops:[ChartInkStop]?
  var groupKey,symbol:String?
  var xLayer,note,marker:Int?
  var masked:Bool?
  var maskIndex:Int?
}
private struct PocketTick:Encodable {
  var value:Double
  var label:String
  var grid:Bool?
  var gridInk,ink:String?
  var dash:[Double]?
  var center,dx,dy:Double?
}
private struct AccessibleChart:Encodable{
  let title:String?
  let details:String
  let rows:[String]
  let total:Int
}
private struct PocketChart:Encodable {
  var accessible:AccessibleChart?
  var data:[PocketPoint]=[]
  var left=false
  var columns=false
  var lines=true
  var xLabels=true
  var yLabels=true
  var ticks:Int?
  var xFont,yFont:String?
  var xTitle,yTitle:PocketAxisTitle?
  var automaticDateAxis:Bool?
  var marks:[PocketTick]?
  var xMarks,oppositeMarks:[PocketTick]?
  var xLayers:Bool?
  var xStride:Int?
  var lower,upper,start,end,visible,initial:Double?
  var includesZero: Bool?
  var legend,alignment:String?
  var spacing:Double?
  var interactive=false
  var measurePlot:Bool?
  var dateSelection:Bool?
  var alignTo:Double?
  var xTop:Bool?
  var reversed:Bool?
  var yEndPadding,yStartPadding:Double?
  var continuous:[ChartInkStop]?
  var insetMarks:[PocketTick]?
  var plotSurface,plotBorder:String?
  var plotRadius:Double?
}
// Use actual calendar boundaries (including DST) even if no data was
// collected on a given day. Date strides and data units are independent.
private extension AxisMarks {
  // Continuous numeric scales may have thousands of samples between two
  // labels. Evaluate axis builders at actual ticks, including interval ends.
  func numericTicks(_ data:[PocketPoint],start:Double?,end:Double?,integers:Bool,
                    font:inout String?)->[PocketTick]?{
    var low=Double.infinity,high = -Double.infinity
    for mark in data where mark.kind != "rule" && mark.kind != "band" {
      guard let x=mark.abscissa,mark.timestamp==nil,
            mark.kind != "bar",mark.kind != "rectangle",mark.kind != "horizontal" else{return nil}
      low=min(low,x,mark.until ?? x)
      high=max(high,x,mark.until ?? x)
    }
    if let start,let end {low=start;high=end}
    guard low.isFinite,high.isFinite,high>low else{return nil}
    var valuesToDraw=[Double]()
    if let explicit=values.explicit {
      valuesToDraw=explicit.compactMap { input in
        if let n=input as? any BinaryInteger{return Double(n)}
        return input as? Double
      }
    }else{
      let count=Double(max(1,min(128,values.desiredCount ?? 6)))
      let step=max((high-low)/count,values.minimumStride ?? 0,integers ? 1:0)
      let scale=pow(10.0,floor(log10(step)))
      let interval=([1.0,2,2.5,5,10].first{ n in
        n*scale>=step && (!integers || (n*scale).rounded()==n*scale)
      } ?? 10)*scale
      guard interval.isFinite,interval>0 else{return nil}
      let first=ceil(low/interval-1e-8)
      for i in 0...128 {
        let value=(first+Double(i))*interval
        if value>high+interval*1e-7{break}
        valuesToDraw.append(value)
      }
    }
    return valuesToDraw.enumerated().map{ index,value in
      let axis=resolve(value,index:index,count:valuesToDraw.count)
      font=font ?? axis.font
      let caption=axis.caption
      let text=axis.label(value) ?? value.formatted(.number.precision(.fractionLength(0...3)))
      var tick=PocketTick(value:value,label:text,grid:axis.grid,gridInk:axis.line?.tint,
                          ink:caption?.tint,dash:axis.line?.dash)
      if caption?.centered==true,index+1<valuesToDraw.count{
        tick.center=(valuesToDraw[index+1]-value)/2
      }else if caption?.centered==true {tick.label=""}
      if let caption{tick.dx=caption.dx;tick.dy=caption.dy}
      return tick
    }
  }
  func dateTicks(start:Double?,end:Double?,font:inout String?)->[PocketTick]?{
    let dates:[Date]
    let calendar=Calendar.current
    if let input=values.explicit as? [Date] {
      dates=input
    } else if let unit=values.component,let start,let end,start<end {
      let low=Date(timeIntervalSince1970:start),high=Date(timeIntervalSince1970:end)
      var date=calendar.dateInterval(of:unit,for:low)?.start ?? low
      var ticks=[Date]()
      while date<=high {
        // Very long domains fall back to the sparse series labels.
        guard ticks.count<512 else{return nil}
        ticks.append(date)
        guard let next=calendar.date(byAdding:unit,value:values.stride,to:date),next>date else{break}
        date=next
      }
      dates=ticks
    } else {return nil}
    return dates.enumerated().map {index,date in
      let axis=resolve(date,index:index,count:dates.count)
      font=font ?? axis.font
      let caption=axis.caption
      let label=axis.label(date) ?? date.formatted(date:.abbreviated,time:.omitted)
      var tick=PocketTick(value:date.timeIntervalSince1970,label:label,grid:axis.grid,
                          gridInk:axis.line?.tint,ink:caption?.tint,dash:axis.line?.dash)
      if let unit=values.component,caption?.centered==true,
         let next=calendar.date(byAdding:unit,value:values.stride,to:date){
        tick.center=next.timeIntervalSince(date)/2
      }
      if let caption {
        if caption.dx != 0{tick.dx=caption.dx}
        if caption.dy != 0{tick.dy=caption.dy}
      }
      return tick
    }
  }
}
enum InterpolationMethod:String,CustomStringConvertible {
  case linear,catmullRom,monotone,stepStart,stepEnd,stepCenter,cardinal
  var description:String{rawValue}
}
enum ChartScaleDomain { case automatic(includesZero: Bool = true,reversed:Bool=false) }
enum ChartRange {case plotDimension(startPadding:CGFloat=0,endPadding:CGFloat=0)}
enum MarkStackingMethod:String {case standard,unstacked,center,normalized}
private struct ChartInkStop:Encodable{
  var ink:String
  var location:Double
  static func palette(_ gradient:Gradient,reverse:Bool=false)->[Self]{
    let stops=gradient.stops.map{Self(ink:$0.color.rawValue,location:reverse ? 1-$0.location:$0.location)}
    return reverse ? stops.reversed():stops
  }
}
enum AnnotationPosition:String {case automatic,top,bottom,leading,trailing,overlay}
struct AnnotationContext {let targetSize:CGSize}
enum ChartLegendPosition:String {case automatic,top,bottom,leading,trailing,bottomLeading,bottomTrailing,topLeading,topTrailing}
private struct PocketAxisTitle:Encodable{
  let text,edge,alignment:String
  let gap:Double
}
private func chartText(_ view:any View)->String {
  if let group=view as? Group {return group.children.map(chartText).joined()}
  if let item=view as? PocketElement {
    if item.kind == .text {return item.value}
    if let child=item.children{return chartText(child)}
  }
  return ""
}
typealias ChartContentBuilder=ViewBuilder
protocol ChartContent:View {}
func Plot(@ChartContentBuilder content:()->Group)->Group{content()}
extension Group:ChartContent {}
private protocol ChartDatum {
  func point(_ dateStyle:Date.FormatStyle?) -> PocketPoint
  var attachment:Group? {get}
  var marker:Group? {get}
  var maskContent:Group? {get}
  var labelGap:Double {get}
  var xValue:Any? {get}
}
private struct ChartModifier: ChartContent,Primitive {
  let content:any View
  var marker:Group?
  let apply:(inout PocketPoint)->Void
  func emit(_ parent:UInt32,_ key:UInt64){content.emit(parent,key)}
}
extension ChartContent {
  func interpolationMethod(_ method:InterpolationMethod)->some ChartContent{
    ChartModifier(content:self){$0.curve=method.rawValue}
  }
  func symbol(@ViewBuilder _ content:()->Group)->some ChartContent{
    ChartModifier(content:self,marker:content()){_ in}
  }
  func symbol(_ shape:PocketElement)->some ChartContent{
    ChartModifier(content:self){$0.setSymbol(shape)}
  }
  func position(by value:any PocketPlotValue,axis:Axis = .horizontal,span:MarkDimension = .automatic)->some ChartContent{
    ChartModifier(content:self){$0.group=value.raw}
  }
  func symbol(by symbol:any PocketPlotValue)->some ChartContent{
    ChartModifier(content:self){$0.symbol=symbol.raw}
  }
  func symbolSize(_ size:CGFloat)->some ChartContent{
    ChartModifier(content:self){$0.size=size}
  }
  func foregroundStyle(by value:any PocketPlotValue)->some ChartContent{
    ChartModifier(content:self){$0.series=value.raw;$0.scaleValue=value.number}
  }
  func lineStyle(_ style:StrokeStyle)->some ChartContent {
    ChartModifier(content:self){$0.stroke=style.lineWidth;$0.dash=style.dash}
  }
  func foregroundStyle(_ gradient:LinearGradient)->some ChartContent {
    ChartModifier(content:self) { point in
      let colors=gradient.startPoint.y>gradient.endPoint.y ? Array(gradient.colors.reversed()):gradient.colors
      point.start=colors.first?.rawValue ?? point.start
      point.end=colors.last?.rawValue
    }
  }
}
private extension PocketPoint{
  mutating func setSymbol(_ shape:PocketElement){
    let parts=shape.value.split(separator:" ")
    if shape.kind == .shape,let name=parts.first{
      symbol="@"+String(name)
      if parts.count>2{ring=Double(parts[2])}
    }
  }
}
protocol PocketMarkKind { static var type:String {get} }
enum PocketBar:PocketMarkKind {static let type="bar"}
enum PocketLineMarkKind:PocketMarkKind {static let type="line"}
enum PocketPointMark:PocketMarkKind {static let type="point"}
enum PocketArea:PocketMarkKind {static let type="area"}
enum PocketSector:PocketMarkKind {static let type="sector"}
enum PocketRule:PocketMarkKind {static let type="rule"}
enum PocketRectangle:PocketMarkKind {static let type="rectangle"}
typealias RectangleMark=ChartMark<PocketRectangle>
typealias BarMark=ChartMark<PocketBar>
typealias LineMark=ChartMark<PocketLineMarkKind>
typealias AreaMark=ChartMark<PocketArea>
typealias PointMark=ChartMark<PocketPointMark>
typealias SectorMark=ChartMark<PocketSector>
typealias RuleMark=ChartMark<PocketRule>
struct ChartMark<Kind:PocketMarkKind>:Primitive,ChartDatum,ChartContent {
  private var entry:PocketPoint
  private var date:Date?
  fileprivate var xValue:Any?
  fileprivate var attachment:Group?
  fileprivate var marker:Group?
  fileprivate var maskContent:Group?
  fileprivate var labelGap=4.0
  init(x:any PocketPlotValue,y:any PocketPlotValue,width:MarkDimension = .automatic,
       height:MarkDimension = .automatic,stacking:MarkStackingMethod = .standard) {
    date=x.date
    xValue=x.source
    entry=PocketPoint(kind:Kind.type,x:x.raw,y:y.raw,measure:y.name,value:y.number ?? 0)
    entry.interval=x.interval
    entry.abscissa=x.number
    if stacking != .standard{entry.stacking=stacking.rawValue}
    if y.number==nil{entry.yCategory=y.raw}
    if case .fixed(let h)=height{entry.barHeight=h}
    if case .ratio(let ratio)=height{entry.barRatio=ratio}
    if case .fixed(let w)=width{entry.width=w}
    if case .ratio(let ratio)=width{entry.widthRatio=ratio}
  }
  init(x:any PocketPlotValue,y:any PocketPlotValue,series:any PocketPlotValue){
    self.init(x:x,y:y)
    entry.groupKey=series.raw
  }
  init(x:any PocketPlotValue,yStart:any PocketPlotValue,yEnd:any PocketPlotValue,series:(any PocketPlotValue)?=nil,width:MarkDimension = .automatic){
    self.init(x:x,y:yEnd,width:width)
    entry.base=yStart.number
    entry.groupKey=series?.raw
  }
  init(x:any PocketPlotValue) where Kind==PocketBar{
    self.init(x:x,y:.value("",""))
    entry.kind="horizontal"
    entry.measure=x.name
    entry.value=x.number ?? 0
  }
  init(xStart:any PocketPlotValue,xEnd:any PocketPlotValue,y:any PocketPlotValue,
       height:MarkDimension = .automatic) where Kind==PocketBar{
    self.init(x:xStart,y:y,height:height)
    entry.kind="span"
    entry.until=xEnd.date?.timeIntervalSince1970 ?? xEnd.number
    entry.yCategory=y.raw
  }
  init(xStart:any PocketPlotValue,xEnd:any PocketPlotValue,yStart:any PocketPlotValue,yEnd:any PocketPlotValue)
    where Kind==PocketRectangle{
    self.init(x:xStart,yStart:yStart,yEnd:yEnd)
    entry.kind="cell"
    entry.until=xEnd.date?.timeIntervalSince1970 ?? xEnd.number
  }
  init(x:any PocketPlotValue) where Kind==PocketRule{
    self.init(x:x,y:.value(x.name,0))
    entry.verticalRule=true
    entry.start=Color.primary.rawValue
  }
  init(xStart:any PocketPlotValue,xEnd:any PocketPlotValue,y:any PocketPlotValue) where Kind==PocketRule{
    self.init(x:xStart,y:y)
    entry.until=xEnd.date?.timeIntervalSince1970 ?? xEnd.number
  }
  init(xStart:any PocketPlotValue,xEnd:any PocketPlotValue) {
    self.init(x:xStart,y:.value("",0))
    entry.kind="band"
    entry.until=xEnd.date?.timeIntervalSince1970 ?? xEnd.number
    entry.start=Color.primary.rawValue
  }
  init(y:any PocketPlotValue){
    entry=PocketPoint(kind:Kind.type,x:y.name,y:y.raw,measure:y.name,value:y.number ?? 0)
  }
  init(angle:any PocketPlotValue,innerRadius:MarkDimension = .automatic,outerRadius:MarkDimension = .automatic,angularInset:CGFloat=0) {
    entry=PocketPoint(kind:"sector",x:angle.name,y:angle.raw,measure:angle.name,value:angle.number ?? 0)
    if case .ratio(let fraction)=innerRadius{entry.hole=fraction}
    if case .ratio(let fraction)=outerRadius{entry.outer=fraction}
    entry.gap=angularInset
  }
  func accessibilityHidden(_ hidden:Bool)->Self{var copy=self;copy.entry.hidden=hidden;return copy}
  func symbolSize(_ size:CGSize)->Self{symbolSize(size.width*size.height)}
  func interpolationMethod(_ method:InterpolationMethod)->Self {var copy=self;copy.entry.curve=method.rawValue;return copy}
  func symbol(by symbol:any PocketPlotValue)->Self {var copy=self;copy.entry.symbol=symbol.raw;return copy}
  func symbol(_ shape:PocketElement)->Self{
    var copy=self;copy.entry.setSymbol(shape);return copy
  }
  func symbol<S:ChartSymbolShape>(_ shape:S)->Self{
    var copy=self
    let glyph=shape.path(in:CGRect(x:0,y:0,width:1,height:1))
    if !glyph.commands.isEmpty {copy.entry.vector=glyph.commands}
    else{copy.entry.symbol=glyph.primitive==2 ? "@circle":"@square"}
    return copy
  }
  func symbol(_ shape:BasicChartSymbolShape)->Self{var copy=self;copy.entry.symbol="@"+shape.rawValue;return copy}
  func symbol(@ViewBuilder _ content:()->Group)->Self{var copy=self;copy.marker=content();return copy}
  func zIndex(_ layer:Double)->Self{var copy=self;copy.entry.layer=layer;return copy}
  func accessibilityIdentifier(_ id:String)->Self{var copy=self;copy.entry.identifier=id;return copy}
  func offset(x:CGFloat)->Self{var copy=self;copy.entry.dx=x;return copy}
  func offset(y:CGFloat)->Self{offset(yStart:y,yEnd:y)}
  func offset(yStart:CGFloat,yEnd:CGFloat)->Self{
    var copy=self;copy.entry.baseOffset=yStart;copy.entry.endOffset=yEnd;return copy
  }
  func symbolSize(_ size:CGFloat)->Self {var copy=self;copy.entry.size=size;return copy}
  func lineStyle(_ style:StrokeStyle)->Self {
    var copy=self;copy.entry.stroke=style.lineWidth;copy.entry.dash=style.dash;return copy
  }
  func opacity(_ value:Double)->Self {var copy=self;copy.entry.opacity=value;return copy}
  func cornerRadius(_ radius:CGFloat,style:RoundedCornerStyle = .continuous)->Self {var copy=self;copy.entry.radius=radius;return copy}
  func mask(@ChartContentBuilder content:()->Group)->Self {
    var copy=self
    copy.entry.masked=true
    copy.maskContent=content()
    return copy
  }
  func clipShape<S:Shape>(_ shape:S)->Self {cornerRadius(Double(shape.shape) ?? 0)}
  func annotation(position:AnnotationPosition = .automatic,alignment:Alignment = .center,spacing:CGFloat=4,
                  overflowResolution:AnnotationOverflowResolution = .init(),
                  @ViewBuilder content:()->Group)->Self{
    var copy=self
    let group=content()
    let text=chartText(group)
    if !text.isEmpty {copy.entry.annotation=text}
    if !group.children.isEmpty && (group.children.first as? PocketElement)?.kind != .text {
      copy.attachment=group
      copy.labelGap=spacing
    }
    return copy
  }
  func annotation(position:AnnotationPosition = .automatic,alignment:Alignment = .center,spacing:CGFloat=4,
                  overflowResolution:AnnotationOverflowResolution = .init(),
                  @ViewBuilder content:(AnnotationContext)->Group)->Self{
    let size=CGSize(width:entry.width ?? 0,height:entry.stroke ?? 0)
    return annotation(position:position,alignment:alignment,spacing:spacing,overflowResolution:overflowResolution){
      content(AnnotationContext(targetSize:size))
    }
  }
  func position(by value:any PocketPlotValue,axis:Axis = .horizontal,span:MarkDimension = .automatic)->Self {
    var copy=self
    copy.entry.group=value.raw
    if case .ratio(let ratio)=span,copy.entry.width==nil{copy.entry.widthRatio=ratio}
    return copy
  }
  func foregroundStyle(by value:any PocketPlotValue)->Self {
    var copy=self;copy.entry.series=value.raw;copy.entry.scaleValue=value.number;return copy
  }
  func foregroundStyle(_ color: Color)->Self {
    var copy=self;copy.entry.start=color.rawValue;return copy
  }
  func foregroundStyle(_ gradient:LinearGradient)->Self {
    var copy=self
    let colors=gradient.startPoint.y>gradient.endPoint.y ? Array(gradient.colors.reversed()):gradient.colors
    copy.entry.start=colors.first?.rawValue ?? entry.start
    copy.entry.end=colors.last?.rawValue
    if gradient.gradient.stops.count>2{
      copy.entry.stops=ChartInkStop.palette(gradient.gradient,reverse:gradient.startPoint.y>gradient.endPoint.y)
    }
    return copy
  }
  func foregroundStyle(_ style:AnyShapeStyle)->Self {
    var copy=self
    if let color=style.baseColor {copy.entry.start=color.rawValue}
    return copy
  }
  func foregroundStyle<S:ShapeStyle>(_ style:S)->Self {
    if let color=style as? Color {return foregroundStyle(color)}
    guard let gradient=style as? LinearGradient else {return self}
    return foregroundStyle(gradient)
  }
  func accessibilityLabel(_ value:String)->Self {
    var copy=self;copy.entry.label=value;return copy
  }
  func accessibilityValue(_ value:String)->Self {
    var copy=self;copy.entry.readout=value;return copy
  }
  fileprivate func point(_ dateStyle:Date.FormatStyle?) -> PocketPoint {
    var result=entry
    if let date {
      result.timestamp=date.timeIntervalSince1970
      if let dateStyle {result.x=date.formatted(dateStyle)}
    }
    return result
  }
  func emit(_ parent:UInt32,_ key:UInt64){}
}
// Modifier order matters: an app may wrap a Chart in a conditional @ViewBuilder
// returning some View before it sets axes, a selection or the visible domain.
private struct ChartSettings {
  var dataset=PocketChart()
  var depthRange:ClosedRange<Double>?
  var depthLabel:String?
  var describe:(()->AccessibleChart)?
  var horizontal:AxisMarks?
  var opposite:AxisMarks?
  var vertical:AxisMarks?
  var inset:AxisMarks?
  var palette:[String:String]=[:]
  var select:((Double?)->Void)?
  var behind=[(ChartProxy)->Group]()
  var above=[(ChartProxy)->Group]()
  var scroll=false
}
private var chartSettings=ChartSettings()
private struct ConfiguredChart:Primitive {
  let content:any View
  let configure:(inout ChartSettings)->Void
  func emit(_ parent:UInt32,_ key:UInt64) {
    let previous=chartSettings
    defer {chartSettings=previous}
    configure(&chartSettings)
    content.emit(parent,key)
  }
}
// Swift closures keep a stable reference to the last host measurement.
// Use the actual canvas scale (including scroll offset and label gutters).
private final class ChartGeometry{
  var frame:CGRect?
  var first=0.0,last=0.0,bottom=0.0,top=0.0
  func update(_ e:Event){
    if e.phase==6{frame=CGRect(x:e.x,y:e.y,width:e.startX,height:e.startY)}
    if e.phase==25{first=e.x;last=e.y;bottom=e.startX;top=e.startY}
  }
}
struct PlotAnchor {
  let legend:String?
  let gap:CGFloat
  fileprivate var metrics:ChartGeometry?
}
struct ChartProxy {
  let plotAreaFrame:PlotAnchor
  fileprivate var categories=[String]()
  var plotFrame:PlotAnchor?{plotAreaFrame}
  var plotAreaSize:CGSize{plotAreaFrame.metrics?.frame?.size ?? .zero}
  var plotSize:CGSize{plotAreaSize}
  private func number<T>(_ value:T)->Double?{
    switch value{
    case let v as Date:return v.timeIntervalSince1970
    case let v as Double:return v
    case let v as Int:return Double(v)
    case let v as Int64:return Double(v)
    case let v as Float:return Double(v)
    case let v as Decimal:return NSDecimalNumber(decimal:v).doubleValue
    default:return nil
    }
  }
  private func convert<T>(_ value:Double,_ type:T.Type)->T?{
    guard value.isFinite else{return nil}
    if type==Date.self{return Date(timeIntervalSince1970:value) as? T}
    if type==Int.self{return Int(exactly:value.rounded()) as? T}
    if type==Int64.self{return Int64(exactly:value.rounded()) as? T}
    if type==Float.self{return Float(value) as? T}
    if type==Decimal.self{return Decimal(value) as? T}
    return value as? T
  }
  func position<T:Plottable>(forX value:T)->CGFloat?{
    guard let m=plotAreaFrame.metrics,let size=m.frame?.size else{return nil}
    if let key=value as? String,let i=categories.firstIndex(of:key){
      return (Double(i)+0.5)*size.width/Double(categories.count)
    }
    guard let n=number(value),m.first != m.last else{return nil}
    return (n-m.first)*size.width/(m.last-m.first)
  }
  func position<T:Plottable>(forY value:T)->CGFloat?{
    guard let m=plotAreaFrame.metrics,let size=m.frame?.size,
          let n=number(value),m.top != m.bottom else{return nil}
    return (m.top-n)*size.height/(m.top-m.bottom)
  }
  func value<T:Plottable>(atX position:CGFloat,as type:T.Type=T.self)->T?{
    guard let m=plotAreaFrame.metrics,let width=m.frame?.width,width>0,
          position>=0,position<=width else{return nil}
    if type==String.self,!categories.isEmpty{
      let index=min(categories.count-1,Int(position/width*Double(categories.count)))
      return categories[index] as? T
    }
    return convert(m.first+(m.last-m.first)*position/width,type)
  }
  func value<T:Plottable>(atY position:CGFloat,as type:T.Type=T.self)->T?{
    guard let m=plotAreaFrame.metrics,let height=m.frame?.height,height>0,
          position>=0,position<=height else{return nil}
    return convert(m.top-(m.top-m.bottom)*position/height,type)
  }
  func position<X:Plottable,Y:Plottable>(for point:(x:X,y:Y))->CGPoint?{
    guard let x=position(forX:point.x),let y=position(forY:point.y) else{return nil}
    return CGPoint(x:x,y:y)
  }
  func value<X:Plottable,Y:Plottable>(at point:CGPoint,as type:(X,Y).Type=(X,Y).self)->(X,Y)?{
    guard let x:X=value(atX:point.x),let y:Y=value(atY:point.y) else{return nil}
    return (x,y)
  }
}
extension GeometryProxy {
  subscript(anchor:PlotAnchor) -> CGRect {
    if let frame=anchor.metrics?.frame{return frame}
    var origin=CGPoint.zero,span=size
    if let legend=anchor.legend {
      if legend=="trailing" || legend=="leading" {
        let width=min(size.width*0.42,124)+anchor.gap
        span.width=max(0,size.width-width)
        if legend=="leading" {origin.x=width}
      }else{
        let height=18+anchor.gap
        span.height=max(0,size.height-height)
        if legend=="top"{origin.y=height}
      }
    }
    return CGRect(origin:origin,size:span)
  }
}
extension View {
  private func configureChart(_ block:@escaping (inout ChartSettings)->Void)->some View {
    ConfiguredChart(content:self, configure:block)
  }
  func chartXAxis(@PocketAxisMarksBuilder _ axis:()->[AxisMarks])->some View{
    let groups=axis()
    return configureChart{
      $0.horizontal=groups.first{$0.position != .top} ?? groups.first
      if groups.count>1{$0.opposite=groups.first{$0.position == .top}}
    }
  }
  func chartYAxis(@PocketAxisMarksBuilder _ axis:()->[AxisMarks])->some View{
    let groups=axis()
    return configureChart{
      $0.vertical=groups.first{$0.preset != .inset} ?? groups.first
      $0.inset=groups.first{$0.preset == .inset}
    }
  }
  func chartXAxis(_ visibility:Visibility)->some View{
    configureChart{$0.dataset.xLabels=visibility != .hidden}
  }
  func chartYAxis(_ visibility:Visibility)->some View{
    configureChart{$0.dataset.yLabels=visibility != .hidden}
  }
  func chartXAxisLabel(_ title:String,position:AxisMarkPosition = .automatic,
                       alignment:Alignment = .center,spacing:CGFloat?=nil)->some View{
    configureChart{$0.dataset.xTitle=PocketAxisTitle(text:title,edge:position.rawValue,
      alignment:alignment.rawValue,gap:spacing ?? 4)}
  }
  func chartYAxisLabel(_ title:String,position:AxisMarkPosition = .automatic,
                       alignment:Alignment = .center,spacing:CGFloat?=nil)->some View{
    configureChart{$0.dataset.yTitle=PocketAxisTitle(text:title,edge:position.rawValue,
      alignment:alignment.rawValue,gap:spacing ?? 4)}
  }
  func chartXAxisLabel(position:AxisMarkPosition = .automatic,alignment:Alignment = .center,
                       spacing:CGFloat?=nil,@ViewBuilder content:()->Group)->some View{
    chartXAxisLabel(chartText(content()),position:position,alignment:alignment,spacing:spacing)
  }
  func chartYAxisLabel(position:AxisMarkPosition = .automatic,alignment:Alignment = .center,
                       spacing:CGFloat?=nil,@ViewBuilder content:()->Group)->some View{
    chartYAxisLabel(chartText(content()),position:position,alignment:alignment,spacing:spacing)
  }
  func chartYScale(domain:ClosedRange<Double>)->some View{
    configureChart{$0.dataset.lower=domain.lowerBound;$0.dataset.upper=domain.upperBound}
  }
  func chartYScale<T:BinaryInteger>(domain:ClosedRange<T>)->some View{
    configureChart{$0.dataset.lower=Double(domain.lowerBound);$0.dataset.upper=Double(domain.upperBound)}
  }
  func chartYScale(domain: ChartScaleDomain) -> some View {
    configureChart { chart in
      switch domain {
      case .automatic(let includesZero,let reversed):
        chart.dataset.reversed=reversed
        chart.dataset.lower = nil
        chart.dataset.upper = nil
        chart.dataset.includesZero = includesZero
      }
    }
  }
  func chartYScale(range:ChartRange)->some View{
    configureChart{
      if case .plotDimension(let start,let end)=range{
        $0.dataset.yStartPadding=start;$0.dataset.yEndPadding=end
      }
    }
  }
  func chartXScale(domain:ClosedRange<Double>)->some View{
    configureChart{$0.dataset.start=domain.lowerBound;$0.dataset.end=domain.upperBound}
  }
  func chartXScale<T:BinaryInteger>(domain:ClosedRange<T>)->some View{
    chartXScale(domain:Double(domain.lowerBound)...Double(domain.upperBound))
  }
  func chartXScale(domain:ClosedRange<Date>)->some View{
    configureChart{
      $0.dataset.start=domain.lowerBound.timeIntervalSince1970
      $0.dataset.end=domain.upperBound.timeIntervalSince1970
    }
  }
  func chartScrollableAxes(_ axes:Axis.Set)->some View{
    configureChart{$0.scroll=axes.contains(.horizontal)}
  }
  func chartXVisibleDomain(length:Int)->some View{configureChart{$0.dataset.visible=Double(length)}}
  func chartXVisibleDomain(length:Double)->some View{configureChart{$0.dataset.visible=length}}
  func chartScrollPosition(initialX:Date)->some View{
    configureChart{$0.dataset.initial=initialX.timeIntervalSince1970}
  }
  func chartScrollTargetBehavior(_ behavior:ChartScrollTargetBehavior)->some View {
    configureChart{chart in
      switch behavior{
      case let .valueAligned(parts,_):
        chart.dataset.alignTo=parts.hour != nil ? 86400 : parts.minute != nil ? 3600:60
      }
    }
  }
  func chartXSelection(value:Binding<Date?>)->some View{
    configureChart{
      $0.dataset.dateSelection=true
      $0.select={seconds in value.wrappedValue=seconds.map{Date(timeIntervalSince1970:$0)}}
    }
  }
  func chartLegend(_ visibility:Visibility)->some View{
    configureChart{
      if visibility == .hidden {$0.dataset.legend="hidden"}
      else if $0.dataset.legend==nil {$0.dataset.legend="bottom"}
    }
  }
  func chartLegend(position:ChartLegendPosition = .automatic,alignment:Alignment = .center,spacing:CGFloat?=nil)->some View{
    configureChart{
      guard $0.dataset.legend != "hidden" else{return}
      let name=position.rawValue
      $0.dataset.legend=name.hasPrefix("bottom") ? "bottom":name.hasPrefix("top") ? "top":name
      $0.dataset.alignment=name.hasSuffix("Leading") ? "leading":name.hasSuffix("Trailing") ? "trailing":alignment.rawValue
      $0.dataset.spacing=spacing
    }
  }
  func chartForegroundStyleScale(range:Gradient)->some View{
    configureChart{$0.dataset.continuous=ChartInkStop.palette(range)}
  }
  func chartForegroundStyleScale<T:Hashable>(domain:[T],range:[Color])->some View{
    configureChart{
      for (value,color) in zip(domain,range){$0.palette[String(describing:value)]=color.rawValue}
    }
  }
  func chartForegroundStyleScale<T:Hashable>(_ styles:[T:Color])->some View{
    configureChart{settings in
      for (value,color) in styles{settings.palette[String(describing:value)]=color.rawValue}
    }
  }
  func chartAngleSelection(value:Binding<Int?>)->some View{
    configureChart{$0.select={point in value.wrappedValue=point.flatMap { Int(exactly:$0.rounded(.up)) }}}
  }
  func chartAngleSelection(value:Binding<Double?>)->some View{
    configureChart{$0.select={value.wrappedValue=$0}}
  }
  func chartBackground(@ViewBuilder content:@escaping (ChartProxy)->Group)->some View{
    configureChart{$0.behind.append(content)}
  }
  func chartOverlay(@ViewBuilder content:@escaping (ChartProxy)->Group)->some View{
    configureChart{$0.above.append(content)}
  }
  func chartPlotStyle(@ViewBuilder content:(Self)->Group)->Group {
    let styled=content(self)
    // A plot's fill must not cover axis captions or the legend. Other view
    // modifiers (including overlays) are still emitted in their original tree.
    guard styled.children.count==1,var base=styled.children.first else{return styled}
    var surface,border:String?
    var radius:Double?
    while let node=base as? PocketElement,let child=node.children {
      switch node.kind {
      case .background:surface=node.value
      case .radius:radius=Double(node.value)
      case .border:border=node.value
      default:return styled
      }
      base=child
    }
    guard let original=base as? Self, surface != nil || border != nil || radius != nil else{return styled}
    return Group([original.configureChart{
      $0.dataset.plotSurface=surface
      $0.dataset.plotBorder=border
      $0.dataset.plotRadius=radius
    }])
  }
}
struct Chart:Primitive {
  let content:Group
  init(@ViewBuilder content:()->Group){self.content=content()}
  init<C:RandomAccessCollection,ID:Hashable>(_ data:C,id:KeyPath<C.Element,ID>,@ViewBuilder content:(C.Element)->Group){
    self.content=ForEach(data,id:id,content:content)
  }
  init<C:RandomAccessCollection>(_ data:C,@ViewBuilder content:(C.Element)->Group) where C.Element:Identifiable {
    self.init(data,id:\.id,content:content)
  }
  func emit(_ parent:UInt32,_ key:UInt64) {
    let settings=chartSettings
    chartSettings=ChartSettings()
    defer{chartSettings=settings}
    let vertical=settings.vertical,horizontal=settings.horizontal
    var result=settings.dataset
    result.left=vertical?.position == .leading
    result.columns=result.xLabels && (horizontal?.grid ?? false)
    result.lines=result.yLabels && (vertical?.grid ?? true)
    result.ticks=vertical?.values.desiredCount
    result.xFont=horizontal?.font
    if horizontal?.position == .top {result.xTop=true}
    result.yFont=vertical?.font
    result.xStride=horizontal?.values.stride
    if !settings.scroll {result.visible=nil}
    result.interactive=settings.select != nil
    var palette=settings.palette
    let colors:[Color]=[.blue,.green,.orange,.purple,.pink,.indigo,.yellow,.red]
    let format=horizontal?.dateFormat
    if horizontal==nil {result.automaticDateAxis=true}
    var modifiers:[(inout PocketPoint)->Void]=[]
    var maskIndex:Int?
    var symbol:Group?
    var layers:[any View]=[]
    var labels:[(offset:Int,value:Any)]=[]
    var seen=Set<String>()
    // Keep the large mark temporaries out of every recursive Group frame.
    func appendMark(_ row:any ChartDatum){
      var point=row.point(format)
      for apply in modifiers.reversed(){apply(&point)}
      guard point.value.isFinite else{return}
      // A mask has its own geometry. Keep one copy of the gradient and
      // associate only this builder's marks with the source rectangle.
      if point.kind=="band",let mask=row.maskContent {
        let previous=maskIndex
        maskIndex=result.data.count
        point.hidden=true
        result.data.append(point)
        collect(mask)
        maskIndex=previous
        return
      }
      if let maskIndex {
        point.maskIndex=maskIndex
      } else if let series=point.series {
        if palette[series]==nil {palette[series]=colors[palette.count%colors.count].rawValue}
        point.start=palette[series] ?? point.start
      }
      if let marker=row.marker ?? symbol,layers.count<200{
        point.marker=layers.count
        layers.append(PocketElement(.effect,"chartMarker",marker))
      }
      if let attachment=row.attachment,layers.count<200 {
        point.note=layers.count
        layers.append(PocketElement(.effect,"chartNote \(row.labelGap)",attachment))
      }
      if horizontal != nil,point.kind != "band",point.kind != "rule",point.kind != "sector" {
        let token=point.timestamp.map {String($0)} ?? point.x
        if seen.insert(token).inserted {
          let value:Any
          if let time=point.timestamp {value=Date(timeIntervalSince1970:time)}
          else {value=row.xValue ?? point.x}
          labels.append((result.data.count,value))
        }
      }
      result.data.append(point)
    }
    func collect(_ item:any View){
      if let row=item as? any ChartDatum {
        appendMark(row)
      } else if let styled=item as? ChartModifier {
        let previous=symbol
        symbol=styled.marker ?? symbol
        modifiers.append(styled.apply)
        collect(styled.content)
        modifiers.removeLast()
        symbol=previous
      } else if let group=item as? Group {
        group.children.forEach(collect)
      } else if let range=item as? RangeRows {
        for i in range.data {collect(range.content(i))}
      } else if let element=item as? PocketElement,let child=element.children{
        let value=element.value
        modifiers.append{point in
          switch element.kind{
          case .color:point.start=value
          case .opacity:point.opacity=Double(value)
          case .accessibility:
            if value.hasPrefix("label "){point.label=String(value.dropFirst(6))}
            if value=="true"{point.hidden=true}
          case .effect where value.hasPrefix("accessValue "):point.readout=String(value.dropFirst(12))
          default:break
          }
        }
        collect(child)
        modifiers.removeLast()
      } else if let custom=item as? any ChartContent{
        collect(custom.body)
      }
    }
    collect(content)
    if result.data.first?.kind=="horizontal" {result.yLabels=false}
    if let horizontal,result.xLabels {
      if let ticks=horizontal.dateTicks(start:result.start,end:result.end,font:&result.xFont) {
        result.xMarks=ticks
        result.oppositeMarks=settings.opposite?.dateTicks(start:result.start,end:result.end,font:&result.xFont)
      } else if let ticks=horizontal.numericTicks(result.data,start:result.start,end:result.end,
                        integers:labels.first?.value is any BinaryInteger,font:&result.xFont) {
        result.xMarks=ticks
      } else {
        for (index,label) in labels.enumerated() {
          let axis=horizontal.resolve(label.value,index:index,count:labels.count)
          if let opposite=settings.opposite {
            let top=opposite.resolve(label.value,index:index,count:labels.count)
            let text=top.label(label.value) ?? ""
            if !text.isEmpty{result.data[label.offset].oppositeCaption=text}
          }
          if let caption=axis.caption {
            result.data[label.offset].axisInk=caption.tint
            if caption.dx != 0 {result.data[label.offset].axisDX=caption.dx}
            if caption.dy != 0 {result.data[label.offset].axisDY=caption.dy}
          }
          result.columns=axis.grid
          result.xFont=axis.font
          if let group=axis.custom, layers.count<200,
            group.children.count>1 || (group.children.first as? PocketElement)?.kind != .text {
            result.xLayers=true
            result.data[label.offset].xLayer=layers.count
            layers.append(PocketElement(.effect,"chartAxis",group))
          } else {
            result.data[label.offset].caption=axis.label(label.value)
          }
        }
      }
    }
    if let vertical,vertical.dynamic,result.yLabels {
      // Evaluate the project's Swift label builder for each numeric tick.
      // Include stacked positive/negative extents without relying on DOM size.
      let includeZero=result.includesZero ?? true
      var low=includeZero ? 0.0 : Double.infinity
      var high=includeZero ? 0.0 : -Double.infinity
      var sums=[String:Double]()
      for point in result.data where point.kind != "sector" && point.kind != "band" && point.verticalRule != true {
        if let base=point.base {low=min(low,base);high=max(high,base)}
        var value=point.value
        if point.kind=="bar"{
          let whereX=point.timestamp.map{String($0)} ?? point.x
          let id=whereX+"\0"+(point.group ?? "")+(value<0 ? "-":"+")
          sums[id,default:0]+=value
          value=sums[id] ?? value
        }
        low=min(low,value);high=max(high,value)
      }
      if !low.isFinite || !high.isFinite {low=0;high=1}
      if low == high && !includeZero {
        let pad=max(abs(high)*0.05,1)
        low-=pad;high+=pad
      }
      low=result.lower ?? low;high=result.upper ?? high
      if high<=low{high=low+1}
      let step=max(vertical.values.minimumStride ?? 0,(high-low)/Double(max(1,min(result.ticks ?? 5,20))))
      let base=pow(10.0,floor(log10(step)))
      let interval=([1.0,2,2.5,5,10].first{$0*base>=step} ?? 10)*base
      if interval>0,interval.isFinite {
        let alignLow=result.lower==nil && vertical.values.roundLowerBound
        let start=alignLow ? floor(low/interval):ceil(low/interval)
        let last=result.upper ?? (vertical.values.roundUpperBound ? ceil(high/interval)*interval : high)
        var ticks=[Double]()
        for i in 0..<32 {
          let value=(start+Double(i))*interval
          if value>last+interval*1e-7{break}
          ticks.append(value)
        }
        if let explicit=vertical.values.explicit {
          ticks=explicit.compactMap { v in
            if let d=v as? Double {return d}
            if let n=v as? Int {return Double(n)}
            return nil
          }
        }
        result.marks=ticks.enumerated().map {index,value in
          let axis=vertical.resolve(value,index:index,count:ticks.count)
          result.yFont=axis.font
          result.lines=axis.grid
          return PocketTick(value:value,label:axis.label(value) ?? value.formatted(.number.precision(.fractionLength(0...3))),
                            grid:axis.grid,gridInk:axis.line?.tint,ink:axis.caption?.tint,dash:axis.line?.dash)
        }
        if let inset=settings.inset {
          result.insetMarks=ticks.enumerated().compactMap { index,value in
            let axis=inset.resolve(value,index:index,count:ticks.count)
            guard let label=axis.label(value),!label.isEmpty else{return nil}
            return PocketTick(value:value,label:label,ink:axis.caption?.tint)
          }
        }
        if result.lower==nil {result.lower=alignLow ? start*interval : low}
        result.upper=last
      }
    }
    if result.legend=="hidden" || palette.isEmpty {result.legend=nil}
    else if result.legend==nil {result.legend="bottom"}
    if result.data.contains(where:{$0.hidden != true}){
      result.accessible=settings.describe?()
    }
    let measure=(!settings.above.isEmpty || !settings.behind.isEmpty) && result.data.first?.kind != "sector"
    let metrics=measure ? retainObject(path(key,0xc474)){ChartGeometry()}:nil
    if measure{result.measurePlot=true}
    let codec=JSONEncoder()
    codec.outputFormatting=[.sortedKeys]
    if let bytes=try? codec.encode(result){
      let select=settings.select
      var action:((Event)->Void)?
      if metrics != nil || select != nil {
        action={event in
          if event.phase==6 || event.phase==25{metrics?.update(event)}
          else{select?(event.x>=0 ? event.x:nil)}
        }
      }
      var plot=PocketElement(.chart,String(decoding:bytes,as:UTF8.self),nil,action)
      let anchor=PlotAnchor(legend:result.legend,gap:result.spacing ?? 6,metrics:metrics)
      var categories=[String]()
      if measure,result.data.first?.timestamp==nil,result.data.first?.abscissa==nil{
        var keys=Set<String>()
        for point in result.data where point.kind != "rule" && keys.insert(point.x).inserted{categories.append(point.x)}
      }
      let proxy=ChartProxy(plotAreaFrame:anchor,categories:categories)
      if !layers.isEmpty {plot=plot.overlay(PocketElement(.effect,"chartLayers",Group(layers)))}
      for behind in settings.behind.reversed(){plot=plot.background(behind(proxy))}
      for above in settings.above.reversed(){plot=plot.overlay(above(proxy))}
      plot.emit(parent,key)
    }
  }
}
