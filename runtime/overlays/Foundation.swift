#sourceLocation(file: "PocketSwift+Foundation.swift", line: 1)
extension SwiftUI.InlineText.StringInterpolation {
  mutating func appendInterpolation(_ value:Date,formatter:DateFormatter){
    appendInterpolation(formatter.string(from:value))
  }
  mutating func appendInterpolation<N:BinaryInteger>(_ value:N,formatter:Foundation.NumberFormatter){
    appendInterpolation(formatter.string(from:NSNumber(value:Double(value))) ?? String(value))
  }
  mutating func appendInterpolation<N:BinaryFloatingPoint>(_ value:N,formatter:Foundation.NumberFormatter){
    appendInterpolation(formatter.string(from:NSNumber(value:Double(value))) ?? String(describing:value))
  }
}
// Use the SDK's locale and calendar rules, including relative day boundaries.
final class RelativeDateTimeFormatter {
  enum UnitsStyle{case full,short,abbreviated,spellOut}
  enum DateTimeStyle{case numeric,named}
  var unitsStyle:UnitsStyle = .full
  var dateTimeStyle:DateTimeStyle = .numeric
  var locale=SwiftUI.environmentValues.locale
  var calendar=Calendar.current
  func localizedString(for date:Date,relativeTo referenceDate:Date)->String{
    var style=Date.AnchoredRelativeFormatStyle(anchor:date,
      presentation:dateTimeStyle == .numeric ? .numeric:.named,
      unitsStyle:unitsStyle == .full ? .wide : unitsStyle == .spellOut ? .spellOut : unitsStyle == .short ? .abbreviated:.narrow)
    style.locale=locale
    style.calendar=calendar
    return style.format(referenceDate)
  }
  func localizedString(fromTimeInterval interval:TimeInterval)->String{
    let reference=Date()
    return localizedString(for:reference.addingTimeInterval(interval),relativeTo:reference)
  }
  func localizedString(from components:DateComponents)->String{
    let reference=Date()
    return localizedString(for:calendar.date(byAdding:components,to:reference) ?? reference,relativeTo:reference)
  }
}
// The WASI Foundation declares this formatter unavailable. Calculate fixed
// elapsed units directly, without treating a duration as a calendar date.
final class DateComponentsFormatter {
  struct Units:OptionSet {
    let rawValue:Int
    static let day=Units(rawValue:1),hour=Units(rawValue:2),minute=Units(rawValue:4),second=Units(rawValue:8)
  }
  enum UnitsStyle {case positional,abbreviated,short,full,brief}
  struct ZeroFormattingBehavior:OptionSet {
    let rawValue:Int
    static let pad=Self(rawValue:1),dropLeading=Self(rawValue:2),dropMiddle=Self(rawValue:4),dropTrailing=Self(rawValue:8)
    static let dropAll:Self=[.dropLeading,.dropMiddle,.dropTrailing]
    static let none:Self=[]
  }
  var allowedUnits:Units=[.day,.hour,.minute,.second]
  var zeroFormattingBehavior:ZeroFormattingBehavior = .dropLeading
  var unitsStyle:UnitsStyle = .positional
  var maximumUnitCount=0
  func string(from interval:TimeInterval)->String?{
    guard interval.isFinite,abs(interval)<Double(Int.max) else{return nil}
    var remaining=Int(abs(interval))
    let units:[(Units,Int,String,String)]=[(.day,86400,"day","d"),(.hour,3600,"hour","h"),
                                         (.minute,60,"minute","m"),(.second,1,"second","s")]
    var parts=[(Int,String,String)]()
    for (unit,scale,long,short) in units where allowedUnits.contains(unit) {
      parts.append((remaining/scale,long,short))
      remaining%=scale
    }
    guard !parts.isEmpty else{return nil}
    let rules=zeroFormattingBehavior
    if rules.contains(.dropLeading){while parts.count>1 && parts.first?.0==0{parts.removeFirst()}}
    if rules.contains(.dropTrailing){while parts.count>1 && parts.last?.0==0{parts.removeLast()}}
    if rules.contains(.dropMiddle){parts=parts.enumerated().compactMap{$0.offset>0 && $0.offset<parts.count-1 && $0.element.0==0 ? nil:$0.element}}
    if maximumUnitCount>0 {parts=Array(parts.prefix(maximumUnitCount))}
    let segments=parts.enumerated().map{ index,part -> String in
      let (n,long,short)=part
      switch unitsStyle {
      case .positional:return (n<10 && (index>0 || rules.contains(.pad)) ? "0":"")+String(n)
      case .abbreviated,.brief:return String(n)+short
      case .short:return String(n)+" "+(short=="m" ? "min":short=="s" ? "sec":short)
      case .full:return String(n)+" "+long+(n==1 ? "":"s")
      }
    }
    return (interval<0 ? "-":"")+segments.joined(separator:unitsStyle == .positional ? ":" : unitsStyle == .full ? ", ":" ")
  }
}
protocol CustomLocalizedStringResourceConvertible {
  var localizedStringResource:SwiftUI.LocalizedStringResource {get}
}
func NSLocalizedString(_ key:String,comment:String)->String{
  SwiftUI.lookupString(key,default:"")
}
func NSLocalizedString(_ key:String,tableName:String?=nil,value:String,comment:String)->String{
  SwiftUI.lookupString(SwiftUI.tablePrefix(tableName)+key,default:value.isEmpty ? key : value)
}
func NSLocalizedString(_ key:String,tableName:String?=nil,bundle:Any?=nil,value:String="",comment:String)->String{
  SwiftUI.lookupString(SwiftUI.tablePrefix(tableName)+key,default:value.isEmpty ? key : value)
}
enum PocketDateStyle {
  case date, time, relative, offset, timer
}
typealias DateStyle=PocketDateStyle
private func dateText(_ date:Date,style:DateStyle)->String {
  let formatter=DateFormatter()
  formatter.locale=environmentValues.locale
  switch style {
  case .date: formatter.dateStyle = .medium
  case .time: formatter.timeStyle = .short
  case .relative, .offset:
    let delta=date.timeIntervalSinceNow
    let sign=style == .relative ? "" : delta < 0 ? "−":"+"
    let format=Duration.UnitsFormatStyle(
      allowedUnits:[.weeks,.days,.hours,.minutes,.seconds],width:.wide,maximumUnitCount:1
    ).locale(environmentValues.locale)
    return sign + Duration.seconds(abs(delta)).formatted(format)
  case .timer:
    let seconds=Int(abs(date.timeIntervalSinceNow.rounded()))
    if seconds>=3600 {return String(format:"%d:%02d:%02d",seconds/3600,(seconds/60)%60,seconds%60)}
    return String(format:"%d:%02d",seconds/60,seconds%60)
  }
  return formatter.string(from:date)
}
extension SwiftUI.PocketElement {
  typealias DateStyle=PocketDateStyle
  init(_ date:Date,style:DateStyle) {
    self.init(verbatim:dateText(date,style:style))
  }
}
extension InlineText.StringInterpolation {
  mutating func appendInterpolation(_ date:Date,style:DateStyle) {
    appendInterpolation(dateText(date,style:style))
  }
}
extension String.StringInterpolation {
  mutating func appendInterpolation<Value: CVarArg>(_ value: Value, specifier: String) {
    appendLiteral(String(format: specifier, value))
  }
}

extension Group {
  func onDelete(perform action: ((IndexSet) -> Void)?) -> EditableRows {
    EditableRows(rows: self, remove: nil).onDelete(perform: action)
  }
  func onMove(perform action: ((IndexSet, Int) -> Void)?) -> EditableRows {
    EditableRows(rows: self, remove: nil).onMove(perform: action)
  }
}
extension EditableRows {
  func onDelete(perform action: ((IndexSet) -> Void)?) -> EditableRows {
    EditableRows(rows: rows, remove: action.map { delete in
      { offset in delete(IndexSet(integer: offset)) }
    }, move: move)
  }
  func onMove(perform action: ((IndexSet, Int) -> Void)?) -> EditableRows {
    EditableRows(rows: rows, remove: remove, move: action.map { move in
      { offset, destination in move(IndexSet(integer: offset), destination) }
    })
  }
}

extension RangeReplaceableCollection {
  mutating func move(fromOffsets offsets: IndexSet, toOffset destination: Int) {
    guard !offsets.isEmpty, let last = offsets.last, last < count,
      (0...count).contains(destination)
    else { return }
    // SwiftUI's destination refers to the collection before removing the
    // selected rows. Preserve their original order across disjoint ranges.
    let selected = enumerated().filter { offsets.contains($0.offset) }.map(\.element)
    let adjusted = destination - offsets.count(in: 0..<destination)
    remove(atOffsets: offsets)
    insert(contentsOf: selected, at: index(startIndex, offsetBy: adjusted))
  }
  mutating func remove(atOffsets offsets: IndexSet) {
    for range in offsets.rangeView.reversed() {
      let start = index(startIndex, offsetBy: range.lowerBound)
      let end = index(start, offsetBy: range.count)
      removeSubrange(start..<end)
    }
  }
}

private enum PocketKern: AttributedStringKey {
  typealias Value = Double
  static let name = "PocketSwift.Kern"
}
func LabeledContent<Style:FormatStyle>(_ title:String,value:Style.FormatInput,format:Style) -> SwiftUI.PocketElement where Style.FormatOutput==String {
  SwiftUI.LabeledContent(title,value:format.format(value))
}
private enum PocketInk: AttributedStringKey {
  typealias Value = SwiftUI.Color
  static let name = "PocketSwift.Ink"
}
private enum PocketFont: AttributedStringKey {
  typealias Value = SwiftUI.Font
  static let name = "PocketSwift.Font"
}
extension AttributedStringProtocol {
  var foregroundColor: SwiftUI.Color? {
    get { self[PocketInk.self] }
    set { self[PocketInk.self]=newValue }
  }
  var font: SwiftUI.Font? {
    get { self[PocketFont.self] }
    set { self[PocketFont.self]=newValue }
  }
}
private enum PocketMarkdown:AttributedStringKey {
  typealias Value=Bool
  static let name="PocketSwift.Markdown"
}
struct InlinePresentationIntent:OptionSet,Hashable,Sendable {
  let rawValue:Int
  static let emphasized=Self(rawValue:1),stronglyEmphasized=Self(rawValue:2)
  static let code=Self(rawValue:4),strikethrough=Self(rawValue:32)
}
private enum PocketEmphasis:AttributedStringKey{
  typealias Value=InlinePresentationIntent
  static let name="PocketSwift.Emphasis"
}
extension SwiftUI.PocketElement {
  struct LineStyle:Hashable,Sendable {static let single=Self()}
}
private enum PocketUnderline:AttributedStringKey{
  typealias Value=SwiftUI.PocketElement.LineStyle
  static let name="PocketSwift.Underline"
}
// corelibs lacks the Darwin attributed-string coders. Round-trip the
// underlying text for local model persistence without archiving objects.
extension AttributedString:@retroactive Codable {
  public init(from decoder:any Decoder)throws{
    self.init(try decoder.singleValueContainer().decode(String.self))
  }
  public func encode(to encoder:any Encoder)throws{
    var value=encoder.singleValueContainer()
    try value.encode(String(characters))
  }
}
extension AttributedString {
  init(localized key:SwiftUI.LocalizedPhrase,table:String?=nil,comment:String?=nil){
    self.init(String(localized:key,table:table,comment:comment))
    self[PocketMarkdown.self]=true
  }
  var inlinePresentationIntent:InlinePresentationIntent?{
    get{self[PocketEmphasis.self]}
    set{self[PocketEmphasis.self]=newValue}
  }
  var underlineStyle:SwiftUI.PocketElement.LineStyle?{
    get{self[PocketUnderline.self]}
    set{self[PocketUnderline.self]=newValue}
  }
  init(markdown text:String)throws{
    self.init(text)
    self[PocketMarkdown.self]=true
  }
}
extension AttributedSubstring {
  var inlinePresentationIntent:InlinePresentationIntent?{
    get{self[PocketEmphasis.self]}
    set{self[PocketEmphasis.self]=newValue}
  }
  var underlineStyle:SwiftUI.PocketElement.LineStyle?{
    get{self[PocketUnderline.self]}
    set{self[PocketUnderline.self]=newValue}
  }
  var kern: Double? {
    get { self[PocketKern.self] }
    set { self[PocketKern.self]=newValue }
  }
}
extension SwiftUI.PocketElement {
  @_disfavoredOverload init(_ string: AttributedString) {
    if string[PocketMarkdown.self]==true{
      self=SwiftUI.InlineText.literal(String(string.characters))
      return
    }
    var children: [any SwiftUI.View]=[]
    for run in string.runs {
      var part = Text(verbatim:String(string[run.range].characters))
      if let font=run[PocketFont.self]{part=part.font(font)}
      if let ink=run[PocketInk.self]{part=part.foregroundStyle(ink)}
      if let intent=run[PocketEmphasis.self]{
        if intent.contains(.emphasized){part=part.italic()}
        if intent.contains(.stronglyEmphasized){part=part.bold()}
        if intent.contains(.code){part=part.monospaced()}
        if intent.contains(.strikethrough){part=part.strikethrough()}
      }
      if run[PocketUnderline.self] != nil {part=part.underline()}
      if let link=run.link {
        part=part.foregroundStyle(.blue)
        if let open=SwiftUI.environmentValues.openInlineLink {
          part=part.onTapGesture{open(link.absoluteString)}
        }
      }
      children.append(run[PocketKern.self].map {part.kerning($0)} ?? part)
    }
    self = children.count > 1 ? PocketElement(.effect,"inlineText",Group(children))
      : (children.first as? PocketElement ?? Text(verbatim:""))
  }
}
