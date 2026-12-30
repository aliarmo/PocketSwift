#sourceLocation(file:"PocketSwift+ChartAccessibility.swift",line:1)
// Preserve the app's ordering and value formatters. A composite candlestick
// can contain two visual marks but one accessible datum with four values.
@MainActor @preconcurrency protocol AXChartDescriptorRepresentable {
  func makeChartDescriptor()->AXChartDescriptor
}
protocol AXDataAxisDescriptor {
  var title:String{get}
  func describe(_ value:AXDataPoint.Value)->String
}
struct AXNumericDataAxisDescriptor:AXDataAxisDescriptor {
  let title:String
  let range:ClosedRange<Double>
  let gridlinePositions:[Double]
  let valueDescriptionProvider:(Double)->String
  func describe(_ value:AXDataPoint.Value)->String{
    switch value{
    case .number(let n):return n.isFinite ? valueDescriptionProvider(n):""
    case .category(let s):return s
    }
  }
}
struct AXCategoricalDataAxisDescriptor:AXDataAxisDescriptor {
  let title:String
  let categoryOrder:[String]
  func describe(_ value:AXDataPoint.Value)->String{
    switch value{
    case .number(let n):return String(n)
    case .category(let s):return s
    }
  }
}
struct AXDataPoint {
  enum Value {case number(Double),category(String)}
  let x:Value
  let y:Value?
  let additionalValues:[Value]
  let label:String?
  init(x:Value,y:Value?=nil,additionalValues:[Value]=[],label:String?=nil){
    self.x=x;self.y=y;self.additionalValues=additionalValues;self.label=label
  }
  init(x:Double,y:Double?=nil,additionalValues:[Value]=[],label:String?=nil){
    self.init(x:.number(x),y:y.map(Value.number),additionalValues:additionalValues,label:label)
  }
  init(x:String,y:Double?=nil,additionalValues:[Value]=[],label:String?=nil){
    self.init(x:.category(x),y:y.map(Value.number),additionalValues:additionalValues,label:label)
  }
}
struct AXDataSeriesDescriptor {
  let name:String
  let isContinuous:Bool
  let dataPoints:[AXDataPoint]
}
struct AXChartDescriptor {
  var title:String?
  var summary:String?
  var xAxis:any AXDataAxisDescriptor
  var yAxis:(any AXDataAxisDescriptor)?
  var additionalAxes:[any AXDataAxisDescriptor]=[]
  var series:[AXDataSeriesDescriptor]
  fileprivate func accessibleChart()->AccessibleChart{
    var rows=[String](),total=0
    for line in series{
      total+=line.dataPoints.count
      for point in line.dataPoints.prefix(500-rows.count){
        var values=[line.name,point.label ?? "",xAxis.describe(point.x)]
        if let axis=yAxis,let y=point.y {values.append(axis.describe(y))}
        for (axis,value) in zip(additionalAxes,point.additionalValues){
          values.append(axis.describe(value))
        }
        var seen=Set<String>()
        rows.append(values.filter{!$0.isEmpty && seen.insert($0).inserted}.joined(separator:", "))
      }
    }
    let axes=[xAxis.title,yAxis?.title ?? ""]+additionalAxes.map(\.title)
    let details=([summary ?? ""]+axes).filter{!$0.isEmpty}.joined(separator:", ")
    return AccessibleChart(title:title,details:details,rows:rows,total:total)
  }
}
extension View {
  func accessibilityChartDescriptor<Descriptor:AXChartDescriptorRepresentable>(_ descriptor:Descriptor)->some View{
    configureChart{ $0.describe={descriptor.makeChartDescriptor().accessibleChart()} }
  }
}
extension UIColor {
  var accessibilityName:String{
    let palette:[(String,Double,Double,Double)]=[
      ("Black",0,0,0),("White",1,1,1),("Gray",0.5,0.5,0.5),("Red",1,0.2,0.19),
      ("Orange",1,0.58,0),("Yellow",1,0.85,0),("Green",0.2,0.78,0.34),
      ("Cyan",0,0.8,1),("Blue",0,0.48,1),("Indigo",0.32,0.31,0.8),
      ("Purple",0.7,0.2,0.87),("Pink",1,0.18,0.34),("Brown",0.61,0.45,0.3)]
    let r=red,g=green,b=blue
    var closest="",distance=Double.infinity
    for (name,x,y,z) in palette{
      let d=(r-x)*(r-x)+(g-y)*(g-y)+(b-z)*(b-z)
      if d<distance{distance=d;closest=name}
    }
    return closest
  }
}
