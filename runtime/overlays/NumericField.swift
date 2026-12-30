#sourceLocation(file:"PocketSwift+NumericField.swift",line:1)
// On WASI, disposing ICU's decimal matcher can trap while Foundation toggles
// parseIntegerOnly. Keep Foundation's formatting, locale and configured
// affixes, and parse the user's input without mutating the ICU formatter.
open class NumberFormatter:Foundation.NumberFormatter,@unchecked Sendable {
  open override func number(from string:String)->NSNumber?{
    pocketNumber(string, editing:false)
  }
}
extension Foundation.NumberFormatter {
  fileprivate func pocketNumber(_ raw:String,editing:Bool)->NSNumber?{
    let trim=CharacterSet.whitespacesAndNewlines
    var text=raw.trimmingCharacters(in:trim)
    guard !text.isEmpty else{return nil}
    func take(_ prefix:String?,_ suffix:String?)->Bool{
      let first=(prefix ?? "").trimmingCharacters(in:trim)
      let last=(suffix ?? "").trimmingCharacters(in:trim)
      guard text.hasPrefix(first),text.hasSuffix(last),text.count>first.count+last.count else{return false}
      text.removeFirst(first.count)
      text.removeLast(last.count)
      text=text.trimmingCharacters(in:trim)
      return true
    }
    let negative=(negativePrefix != positivePrefix || negativeSuffix != positiveSuffix)
      && take(negativePrefix,negativeSuffix)
    if !negative && !take(positivePrefix,positiveSuffix) && !editing && !isLenient{return nil}
    guard !text.isEmpty else{return nil}
    let currency=[Style.currency,.currencyAccounting,.currencyISOCode,.currencyPlural].contains(numberStyle)
    let decimal=(currency ? currencyDecimalSeparator : decimalSeparator) ?? "."
    let grouping=(currency ? currencyGroupingSeparator : groupingSeparator) ?? ","
    let multiplier=self.multiplier?.doubleValue ?? (numberStyle == .percent ? 100:1)
    guard multiplier.isFinite,multiplier != 0 else{return nil}
    var value=negative ? "-":""
    var group=0,groups=[Int](),fraction=false,exponent=false
    for character in text{
      if let digit=character.wholeNumberValue, (0...9).contains(digit){
        value+=String(digit)
        if !fraction && !exponent{group+=1}
      }else if String(character)==decimal && allowsFloats && !fraction && !exponent{
        fraction=true
        value+="."
      }else if (character=="E" || character=="e") && !exponent{
        exponent=true
        value+="e"
      }else if (character=="+" || character=="-" || character=="−") &&
               (value.isEmpty || value.last=="e"){
        value+=character=="+" ? "+":"-"
      }else if usesGroupingSeparator && !fraction && !exponent &&
        (String(character)==grouping || (character.isWhitespace && !grouping.isEmpty && grouping.allSatisfy(\.isWhitespace))){
        guard group>0 else{return nil}
        groups.append(group)
        group=0
      }else{return nil}
    }
    if let first=groups.first,!isLenient{
      let primary=groupingSize>0 ? groupingSize:3
      let other=secondaryGroupingSize>0 ? secondaryGroupingSize:primary
      guard first<=other,group==primary,groups.dropFirst().allSatisfy({$0==other}) else{return nil}
    }
    guard let number=Double(value),number.isFinite else{return nil}
    let result=number/multiplier
    guard result.isFinite,minimum.map({result >= $0.doubleValue}) ?? true,
          maximum.map({result <= $0.doubleValue}) ?? true else{return nil}
    if generatesDecimalNumbers,let decimal=Decimal(string:value,locale:Locale(identifier:"en_US_POSIX")){
      return NSDecimalNumber(decimal:decimal/Decimal(multiplier))
    }
    if multiplier==1,let integer=Int64(value){return NSNumber(value:integer)}
    if multiplier==1,let integer=UInt64(value){return NSNumber(value:integer)}
    return NSNumber(value:result)
  }
}
private final class NumericDraft {
  var text: String?
  var formatted: String?
}
private struct NumericField<Value>: Primitive {
  let title: String
  let value: Binding<Value>
  let formatter: Foundation.NumberFormatter
  let number: (Value) -> NSNumber
  let parse: (NSNumber) -> Value?
  private func read(_ raw: String) -> Value? {
    formatter.pocketNumber(raw,editing:true).flatMap(parse)
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let draft = retainObject(key) { NumericDraft() }
    func display() -> String {
      let n = number(value.wrappedValue)
      return formatter.string(from: n) ?? n.stringValue
    }
    let formatted = display()
    if formatted != draft.formatted { draft.text = nil }
    PocketElement(.formattedField, title + "\0" + (draft.text ?? formatted)) { event in
      guard event.phase == 1 else {
        draft.text = nil
        return
      }
      draft.text = inputText
      if let parsed = read(inputText) {
        value.wrappedValue = parsed
      }
      draft.formatted = display()
    }.emit(parent, key)
  }
}
extension TextField where Label == Group {
init(_ title: String, value: Binding<Double>, formatter: Foundation.NumberFormatter) {
  self.init(configuration:NumericField(
    title: title, value: value, formatter: formatter, number: { NSNumber(value: $0) },
    parse: { $0.doubleValue }))
}
init(_ title: String, value: Binding<Int>, formatter: Foundation.NumberFormatter) {
  self.init(configuration:NumericField(
    title: title, value: value, formatter: formatter, number: { NSNumber(value: $0) },
    parse: { Int(exactly: $0.doubleValue) }))
}
}
