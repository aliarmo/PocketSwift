#sourceLocation(file:"PocketSwift+Measurements.swift",line:1)
// Keep Foundation's actual dimensional conversions. Only formatter APIs
// missing from corelibs are supplied here. Unknown units keep their symbol.
private func displayUnit(_ unit:Unit,plural:Bool,locale:Locale)->String {
  let symbol=unit.symbol
  let words:[String:String]
  switch locale.identifier.prefix(2) {
    case "zh":
      words=["g":"克","kg":"千克","mg":"毫克","kCal":"千卡","kcal":"千卡","cal":"卡","J":"焦耳",
             "m":"米","km":"公里","L":"升","mL":"毫升","cup":"杯","cups":"杯","tbsp":"汤匙","tsp":"茶匙"]
      return words[symbol] ?? symbol
    case "en":
      words=["kCal":"kilocalorie","kcal":"kilocalorie","cal":"calorie","J":"joule","kJ":"kilojoule",
             "g":"gram","kg":"kilogram","mg":"milligram","oz":"ounce","lb":"pound","m":"meter","km":"kilometer",
             "mi":"mile","cm":"centimeter","mm":"millimeter","mL":"milliliter","L":"liter","cup":"cup","cups":"cup",
             "tbsp":"tablespoon","tsp":"teaspoon","qt":"quart","gal":"gallon","pt":"pint","fl oz":"fluid ounce",
             "s":"second","sec":"second","min":"minute","hr":"hour"]
      guard let name=words[symbol] else{return symbol}
      return name+(plural ? "s":"")
    default:return symbol
  }
}
struct PocketMeasurementStyle {
  enum Width {case narrow,abbreviated,wide}
  enum Usage {case asProvided,food,general}
  var width:Width
  var usage:Usage
  static func measurement(width:Width = .abbreviated,usage:Usage = .general)->Self{
    Self(width:width,usage:usage)
  }
}
extension Measurement {
  func formatted(_ style:PocketMeasurementStyle)->String{
    let format=MeasurementFormatter()
    switch style.width{
      case .wide:format.unitStyle = .long
      case .narrow:format.unitStyle = .short
      case .abbreviated:format.unitStyle = .medium
    }
    if style.usage == .food,let energy=self as? Measurement<UnitEnergy>{
      let calories=energy.converted(to:.kilocalories)
      if style.width == .wide && format.locale.identifier.hasPrefix("en"){
        return format.number(calories.value)+(calories.value==1 ? " Calorie":" Calories")
      }
      return format.string(from:calories)
    }
    return format.string(from:self)
  }
}
public final class MeasurementFormatter {
  public enum UnitStyle {case short,medium,long}
  public struct UnitOptions:OptionSet {
    public let rawValue:Int
    public init(rawValue:Int){self.rawValue=rawValue}
    public static let providedUnit=Self(rawValue:1),naturalScale=Self(rawValue:2),temperatureWithoutUnit=Self(rawValue:4)
  }
  public var locale:Locale=SwiftUI.environmentValues.locale
  public var unitStyle:UnitStyle = .medium
  public var unitOptions:UnitOptions=[]
  private var custom:Foundation.NumberFormatter?
  public var numberFormatter:Foundation.NumberFormatter{
    get{
      if let custom{return custom}
      let formatter=NumberFormatter()
      formatter.locale=locale
      formatter.numberStyle = .decimal
      custom=formatter
      return formatter
    }
    set{custom=newValue}
  }
  public init(){}
  fileprivate func number(_ value:Double)->String{
    if let custom,let result=custom.string(from:NSNumber(value:value)){return result}
    return value.formatted(.number.precision(.fractionLength(0...3)).locale(locale))
  }
  public func string<U:Unit>(from measurement:Measurement<U>)->String{
    let value=measurement.value
    let unit=measurement.unit
    let text=number(value)
    if unitOptions.contains(.temperatureWithoutUnit) && unit is UnitTemperature{return text+"°"}
    let name=unitStyle == .long ? displayUnit(unit,plural:abs(value) != 1,locale:locale):unit.symbol
    return text+(unitStyle == .short || locale.identifier.hasPrefix("zh") ? "":" ")+name
  }
  public func string(from unit:Unit)->String {
    unitStyle == .long ? displayUnit(unit,plural:false,locale:locale):unit.symbol
  }
}
enum ListFormatter {
  static func localizedString(byJoining items:[String])->String{
    items.formatted(.list(type:.and).locale(SwiftUI.environmentValues.locale))
  }
}
