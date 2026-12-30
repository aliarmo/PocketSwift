import struct FoundationEssentials.Locale

// A language switch updates the current Swift instance without discarding
// @State. An empty source-language catalog deliberately falls back to keys.
private var translations: [String:String]?
private var language="en"
private var scopedTags:[String]=[]
var hasScopedTranslations:Bool{!scopedTags.isEmpty}
func translationPrefix(for locale:Locale)->String{
  guard !scopedTags.isEmpty else{return ""}
  func canonical(_ value:String)->String{
    value.split(whereSeparator:{$0=="-" || $0=="_"}).joined(separator:"-").lowercased()
  }
  let id=canonical(locale.identifier)
  let lang=id.prefix(while:{$0 != "-"})
  var match=scopedTags.first(where:{canonical($0)==id})
  if match==nil,lang=="zh"{
    let traditional=["zh-tw","zh-hk","zh-mo","zh-hant"].contains(where:{id.hasPrefix($0)})
    match=scopedTags.first(where:{canonical($0).hasPrefix(traditional ? "zh-hant":"zh-hans")})
  }
  if match==nil{match=scopedTags.first(where:{canonical($0)==lang})}
  if match==nil{match=scopedTags.first(where:{canonical($0).prefix(while:{$0 != "-"})==lang})}
  return match.map{"\u{1f}"+$0+"\u{1f}"} ?? ""
}
private func translated(_ key:String,prefix:String="")->String?{
  guard let translations else{return nil}
  if prefix.hasPrefix("\u{1f}"){
    if let result=translations[prefix+key]{return result}
    guard let end=prefix.dropFirst().firstIndex(of:"\u{1f}") else{return nil}
    return translations["\u{1f}*\u{1f}"+prefix[prefix.index(after:end)...]+key]
  }
  let scope=environmentValues.translationScope
  if scope.isEmpty{return translations[prefix+key]}
  return translations[scope+prefix+key] ?? translations["\u{1f}*\u{1f}"+prefix+key]
}
private(set) var previewLocalizations=["en"]
private(set) var translationRevision: UInt = 0
@inline(__always) func localizedTitle(_ key:String) -> String {
  translated(key) ?? key
}
var usesStringTable:Bool{translations != nil}
@_cdecl("install_strings") public func installStrings() {
  let fields = String(decoding:input,as:UTF8.self).split(separator:"\0",omittingEmptySubsequences:false)
  guard fields.count % 2 == 1, let locale=fields.first else {return}
  environmentValues.customLocale=Locale(identifier:String(locale))
  environmentValues.translationScope=""
  language=String(locale.prefix(while:{$0 != "-" && $0 != "_"})).lowercased()
  environmentValues.layoutDirection=["ar","he","fa","ur","ps","yi","sd"].contains(language) ? .rightToLeft : .leftToRight
  var pairs=[String:String](minimumCapacity:fields.count/2)
  for i in stride(from:1,to:fields.count,by:2) { pairs[String(fields[i])] = String(fields[i+1]) }
  if let tags=pairs.removeValue(forKey:"\u{1f}languages"){
    previewLocalizations=tags.split(separator:",").map(String.init)
  }
  scopedTags=pairs.removeValue(forKey:"\u{1f}scopes")?.split(separator:",").map(String.init) ?? []
  translations=pairs.isEmpty ? nil:pairs
  translationRevision &+= 1
}

private func plural(_ value:Int,_ prefix:String)->String{
  let n=value.magnitude
  let scope=prefix.hasPrefix("\u{1f}") ? prefix:environmentValues.translationScope
  let active=scope.isEmpty ? language:scope.dropFirst().prefix(while:{$0 != "-" && $0 != "_" && $0 != "\u{1f}"}).lowercased()
  switch active{
  case "ja","zh","ko","th","vi","id":return "other"
  case "fr","pt":return n<=1 ? "one":"other"
  case "ru","uk":
    if n%10==1 && n%100 != 11{return "one"}
    if (2...4).contains(n%10) && !(12...14).contains(n%100){return "few"}
    return "many"
  case "ar":
    if n==0{return "zero"}
    if n==1{return "one"}
    if n==2{return "two"}
    if (3...10).contains(n%100){return "few"}
    if (11...99).contains(n%100){return "many"}
    return "other"
  default:return n==1 ? "one":"other"
  }
}

// Do not pass catalog text to a printf-style formatter. Only replace
// recognized interpolation placeholders, including reordered %2$@ forms.
private func expand(_ pattern:String,_ values:[String])->String?{
  var index=pattern.startIndex
  var result="",slot=0
  while index<pattern.endIndex {
    let c=pattern[index]
    pattern.formIndex(after:&index)
    if c != "%" {result.append(c);continue}
    guard index<pattern.endIndex else{result+="%";break}
    if pattern[index]=="%" {result+="%";pattern.formIndex(after:&index);continue}
    var position=slot
    let start=index
    while index<pattern.endIndex,pattern[index].isNumber {pattern.formIndex(after:&index)}
    if index != start && index<pattern.endIndex && pattern[index]=="$"{
      guard let p=Int(pattern[start..<index]),p>0 else{return nil}
      position=p-1
      pattern.formIndex(after:&index)
    }
    while index<pattern.endIndex,pattern[index]=="l" {pattern.formIndex(after:&index)}
    guard index<pattern.endIndex,"@diufg".contains(pattern[index]) else{
      result+="%"
      index=start
      continue
    }
    guard values.indices.contains(position),result.utf8.count+values[position].utf8.count<=1048576 else{return nil}
    result+=values[position]
    slot+=1
    pattern.formIndex(after:&index)
  }
  return result
}

struct LocalizedPhrase:ExpressibleByStringLiteral,ExpressibleByStringInterpolation {
  struct StringInterpolation:StringInterpolationProtocol,Hashable{
    var original="", key=""
    var values:[String]=[]
    var count:Int?
    init(literalCapacity:Int,interpolationCount:Int){original.reserveCapacity(literalCapacity)}
    mutating func appendLiteral(_ text:String){
      original+=text
      if usesStringTable { key+=text }
    }
    mutating func appendInterpolation(_ image:Image) {
      let name=image.systemName
      appendInterpolation(["sparkles":"✨","heart.fill":"♥","star.fill":"★","checkmark":"✓"][name] ?? image.named ?? name)
    }
    mutating func appendInterpolation<T>(_ value:T){
      let string=String(describing:value)
      original+=string
      guard usesStringTable else{return}
      values.append(string)
      switch value {
      case is Int,is Int64,is Int32,is Int16,is Int8:
        key+="%lld"
        if count==nil {count=Int(string)}
      case is UInt,is UInt64,is UInt32:
        key+="%llu"
        if count==nil {count=Int(string)}
      case is Float,is Double:key+="%f"
      default:key+="%@"
      }
    }
    func localized(prefix:String="")->String{
      guard translations != nil else{return original}
      if values.isEmpty{return translated(original,prefix:prefix) ?? original}
      var pattern=translated(key,prefix:prefix)
      if let count{
        pattern=translated("\u{1f}"+plural(count,prefix)+"\u{1f}"+key,prefix:prefix) ??
          translated("\u{1f}other\u{1f}"+key,prefix:prefix) ?? pattern
        if count==0{pattern=translated("\u{1f}zero\u{1f}"+key,prefix:prefix) ?? pattern}
      }
      guard let pattern else{return translated(original,prefix:prefix) ?? original}
      return expand(pattern,values) ?? original
    }
  }
  let phrase:StringInterpolation
  var text:String{phrase.localized()}
  init(stringLiteral value:String){
    var builder=StringInterpolation(literalCapacity:value.utf8.count,interpolationCount:0)
    builder.appendLiteral(value)
    phrase=builder
  }
  init(stringInterpolation input:StringInterpolation){phrase=input}
}
// A stored key must remain distinct from String. In particular, a View
// may offer overloads for dynamic values and localized literals, and can
// outlive a change of the preview's language.
struct LocalizedStringKey: ExpressibleByStringLiteral, ExpressibleByStringInterpolation, Hashable {
  typealias StringInterpolation = LocalizedPhrase.StringInterpolation
  let phrase: StringInterpolation
  init(_ text: String) {
    var builder = StringInterpolation(literalCapacity: text.utf8.count, interpolationCount: 0)
    builder.appendLiteral(text)
    phrase = builder
  }
  init(stringLiteral value: String) { self.init(value) }
  init(stringInterpolation value: StringInterpolation) { phrase = value }
  var resolved: String { phrase.localized() }
}
// A literal can be constructed before its .environment(\.locale, ...)
// modifier runs. Retain the key only for apps with per-view translations.
final class ScopedLabel{
  let phrase:LocalizedPhrase.StringInterpolation
  let prefix:String
  let scope=environmentValues.translationScope
  let revision=translationRevision
  init(_ phrase:LocalizedPhrase.StringInterpolation,_ prefix:String){
    self.phrase=phrase
    self.prefix=prefix
  }
}
extension PocketElement {
  mutating func preserveLabel(_ phrase:LocalizedPhrase.StringInterpolation,_ prefix:String=""){
    if hasScopedTranslations && (kind == .text || kind == .button){scopedLabel=ScopedLabel(phrase,prefix)}
  }
  @_disfavoredOverload init(_ key: LocalizedStringKey) {
    self.init(verbatim:key.resolved)
    preserveLabel(key.phrase)
  }
  init(_ key:LocalizedStringKey,tableName:String?=nil,comment:StaticString) {
    self.init(verbatim:key.phrase.localized(prefix:tablePrefix(tableName)))
    preserveLabel(key.phrase,tablePrefix(tableName))
  }
  init(_ key:LocalizedStringKey,tableName:String) {
    self.init(verbatim:key.phrase.localized(prefix:tablePrefix(tableName)))
    preserveLabel(key.phrase,tablePrefix(tableName))
  }
}
@_disfavoredOverload func Label(_ key:LocalizedStringKey,systemImage:String)->PocketElement {
  Label { Text(verbatim:key.resolved) } icon: { Image(systemName:systemImage) }
}
@_disfavoredOverload func Button(_ key:LocalizedStringKey,action:@escaping ()->Void)->PocketElement {
  var button=PocketElement(.button,key.resolved){_ in action()}
  button.preserveLabel(key.phrase)
  return button
}
@_disfavoredOverload func Toggle(_ key:LocalizedStringKey,isOn:Binding<Bool>)->PocketElement {
  pocketToggle(key.resolved,isOn)
}
extension TextField where Label == Group {
  @_disfavoredOverload init(_ key: LocalizedStringKey, text: Binding<String>, onCommit: @escaping () -> Void) {
    self.init(key.resolved, text: text, onCommit: onCommit)
  }
  @_disfavoredOverload init(_ key: LocalizedStringKey, text: Binding<String>, onEditingChanged: @escaping (Bool) -> Void,
                            onCommit: (() -> Void)? = nil) {
    self.init(key.resolved, text: text, onEditingChanged: onEditingChanged, onCommit: onCommit)
  }
  @_disfavoredOverload init(_ key: LocalizedStringKey, text: Binding<String>, prompt: Text? = nil, axis: Axis = .horizontal) {
    self.init(key.resolved, text: text, prompt: prompt, axis: axis)
  }
}
func tablePrefix(_ name:String?)->String {
  guard let name, !name.isEmpty, name != "Localizable" else {return ""}
  return "\u{1d}"+name+"\u{1d}"
}
extension String {
  typealias LocalizationValue=LocalizedPhrase
  init(localized key:LocalizedPhrase,table:String?=nil,comment:String?=nil) {self=key.phrase.localized(prefix:tablePrefix(table))}
  // Keep literal interpolation in LocalizedPhrase. A concrete String
  // overload wins Swift's default-literal scoring before a %lld key exists.
  @_disfavoredOverload init<S:StringProtocol>(localized key:S,table:String?=nil,comment:String?=nil) {self=lookupString(tablePrefix(table)+String(key),default:String(key))}
}
func lookupString(_ key:String,default value:String="")->String {
  let match=key.hasPrefix("\u{1f}") ? translated("",prefix:key):translated(key)
  return match ?? (value.isEmpty ? key:value)
}
