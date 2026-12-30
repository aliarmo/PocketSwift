// Source-compatible pie chart interface for the older iOS Charts library.
// Emit the same chart element and accessible data rows as Swift Charts.
class ChartDataEntry {
  var x:Double,y:Double
  init(x:Double=0,y:Double=0){self.x=x;self.y=y}
}
class PieChartDataEntry:ChartDataEntry {
  var label:String?
  var value:Double{get{y}set{y=newValue}}
  init(value:Double,label:String?=nil){self.label=label;super.init(y:value)}
}
class PieChartDataSet {
  var entries:[ChartDataEntry]
  var label:String?
  var valueFont=UIFont.systemFont(ofSize:13)
  var entryLabelFont:UIFont? = .systemFont(ofSize:12)
  var colors=[UIColor]()
  var valueTextColor=UIColor.white
  var entryLabelColor=UIColor.white
  var drawValuesEnabled=true
  var sliceSpace:CGFloat=0
  init(entries:[ChartDataEntry],label:String?=nil){self.entries=entries;self.label=label}
  func setColor(_ color:UIColor){colors=[color]}
}
class PieChartData {
  var dataSet:PieChartDataSet
  init(dataSet:PieChartDataSet){self.dataSet=dataSet}
}
class PieChartView:UIView {
  var data:PieChartData?
  var holeColor:UIColor?
  var holeRadiusPercent:CGFloat=0.5
  var drawHoleEnabled=true
  var drawEntryLabelsEnabled=true
  var usePercentValuesEnabled=false
  var centerText:String?
  var rotationEnabled=true
  func notifyDataSetChanged(){}
  private struct Slice:Encodable {
    var kind="sector",x:String,y:String,measure:String,value:Double
    var hole:Double,gap:Double,start:String,series:String
  }
  private struct Pie:Encodable {
    var data=[Slice]()
    var legend="bottom"
    var centerText:String?,holeColor:String?
    var valueSize:Double?,entrySize:Double?,valueInk:String,entryInk:String
    var percent:Bool
  }
  override func content()->PocketElement?{
    guard let data else{return nil}
    let set=data.dataSet
    var result=Pie(centerText:centerText,holeColor:holeColor.map{Color($0).rawValue},
      valueSize:set.drawValuesEnabled ? set.valueFont.pointSize:nil,
      entrySize:drawEntryLabelsEnabled ? set.entryLabelFont?.pointSize:nil,
      valueInk:Color(set.valueTextColor).rawValue,entryInk:Color(set.entryLabelColor).rawValue,
      percent:usePercentValuesEnabled)
    let palette=set.colors.isEmpty ? [UIColor.red,.blue,.orange,.green]:set.colors
    for (i,entry) in set.entries.prefix(4096).enumerated() where entry.y.isFinite {
      let label=(entry as? PieChartDataEntry)?.label ?? String(i+1)
      let ink=Color(palette[i%palette.count]).rawValue
      result.data.append(Slice(x:label,y:String(entry.y),measure:set.label ?? "Value",
        value:abs(entry.y),hole:drawHoleEnabled ? min(1,max(0,holeRadiusPercent)):0,
        gap:max(0,set.sliceSpace/2),start:ink,series:label))
    }
    guard let bytes=try? JSONEncoder().encode(result) else{return nil}
    return PocketElement(.chart,String(decoding:bytes,as:UTF8.self))
  }
}
