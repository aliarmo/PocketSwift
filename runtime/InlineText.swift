// Keep embedded, independently styled Text values as child views. Literal
// strings and ordinary value interpolation still use one text record.
struct InlineText: ExpressibleByStringLiteral, ExpressibleByStringInterpolation {
  struct StringInterpolation: StringInterpolationProtocol {
    var pending:String
    var hasStyle=false
    var phrase:LocalizedPhrase.StringInterpolation?
    var elements:[any View]=[]
    init(literalCapacity:Int,interpolationCount:Int){
      pending=""
      pending.reserveCapacity(literalCapacity)
      if usesStringTable{phrase = .init(literalCapacity:literalCapacity,interpolationCount:interpolationCount)}
    }
    mutating func appendLiteral(_ literal:String){
      if !hasStyle { hasStyle = literal.utf8.contains(where: InlineText.isMarker) }
      pending+=literal
      phrase?.appendLiteral(literal)
    }
    mutating func appendInterpolation<T>(_ value:T){pending+=String(describing:value);phrase?.appendInterpolation(value)}
    mutating func appendInterpolation(_ text:Text){
      flush()
      elements.append(text)
    }
    mutating func flush(){
      if !pending.isEmpty {
        elements.append(Text(verbatim:pending))
        pending=""
      }
    }
  }
  let value:PocketElement
  init(stringLiteral value:String) {
    var text=Self.literal(localizedTitle(value))
    if hasScopedTranslations{text.preserveLabel(LocalizedStringKey(value).phrase)}
    self.value=text
  }
  init(stringInterpolation input:StringInterpolation){
    var input=input
    if input.elements.isEmpty {
      let label = input.phrase?.localized() ?? input.pending
      var text=input.hasStyle ? Self.literal(label) : PocketElement(.text,label)
      if let phrase=input.phrase{text.preserveLabel(phrase)}
      value=text
    }else{
      input.flush()
      value=PocketElement(.effect,"inlineText",Group(input.elements))
    }
  }

  // Literal Text accepts inline emphasis. Preserve dynamic Strings and
  // verbatim Text as supplied. Emit the same child runs as nested Text,
  // with no markup sent to the browser or link resolution.
  static func literal(_ value: String) -> PocketElement {
    guard value.utf8.contains(where: isMarker) else { return Text(verbatim: value) }
    let bytes = Array(value.utf8)
    var start = 0, index = 0
    var parts: [any View] = []
    func run(_ lower: Int, _ upper: Int) -> Text {
      Text(verbatim: String(decoding: bytes[lower..<upper], as: UTF8.self))
    }
    func word(_ byte:UInt8)->Bool{(48...57).contains(byte)||(65...90).contains(byte)||(97...122).contains(byte)||byte>=128}
    while index + 2 < bytes.count && parts.count < 64 {
      let marker = bytes[index]
      guard isMarker(marker), index == 0 || (bytes[index - 1] != 92 && !(marker==95 && word(bytes[index-1]))) else {
        index += 1
        continue
      }
      let paired = marker != 96 && bytes[index + 1] == marker
      let triple=paired && (marker==42 || marker==95) && bytes[index+2]==marker
      let width = triple ? 3:paired ? 2:1
      let content = index + width
      guard content<bytes.count,(marker != 126 || paired), bytes[content] > 32, bytes[content] != marker else {
        index = content
        continue
      }
      var end = content + 1
      while end + width <= bytes.count {
        if bytes[end] == marker && (!paired || bytes[end + 1] == marker)
          && (!triple || bytes[end+2]==marker)
          && (marker != 95 || end+width == bytes.count || !word(bytes[end+width]))
          && bytes[end - 1] > 32 && bytes[end - 1] != 92 { break }
        end += 1
      }
      guard end + width <= bytes.count else { break }
      if start < index { parts.append(run(start,index)) }
      let text = run(content,end)
      if marker == 96 { parts.append(PocketElement(.textStyle,"design monospaced",text)) }
      else if marker == 126 { parts.append(text.strikethrough()) }
      else if triple { parts.append(text.bold().italic()) }
      else if paired { parts.append(text.bold()) }
      else { parts.append(text.italic()) }
      start = end + width
      index = start
    }
    guard !parts.isEmpty else { return Text(verbatim:value) }
    if start < bytes.count { parts.append(run(start,bytes.count)) }
    return PocketElement(.effect,"inlineText",Group(parts))
  }

  private static func isMarker(_ c: UInt8) -> Bool { c == 42 || c == 95 || c == 96 || c == 126 }
}
extension PocketElement {
  init(_ content:InlineText){self=content.value}
  @_disfavoredOverload init(_ substring: Substring) { self.init(verbatim: String(substring)) }
}
