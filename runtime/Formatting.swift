import FoundationEssentials

private func localized<F:FormatStyle>(_ format:F) -> F {
  guard let locale = environmentValues.customLocale else { return format }
  return format.locale(locale)
}

extension String.StringInterpolation {
  mutating func appendInterpolation<F: FormatStyle>(_ value: F.FormatInput, format: F)
  where F.FormatOutput == String {
    appendLiteral(localized(format).format(value))
  }
}
extension PocketElement {
  init<F: FormatStyle>(_ value: F.FormatInput, format: F) where F.FormatOutput == String {
    self.init(localized(format).format(value))
  }
}

// Intermediate input ("-", "0.", an unfinished currency symbol) must survive
// unrelated changes. Only a parseable edit changes the binding. On blur the
// current model is formatted again, including changes made by other controls.
private final class FieldDraft {
  var text: String?
  var formatted: String?
}
private struct FormattedField<F: ParseableFormatStyle>: Primitive where F.FormatOutput == String {
  let title: String
  let value: Binding<F.FormatInput>
  let format: F
  func emit(_ parent: UInt32, _ key: UInt64) {
    let draft = retainObject(key) { FieldDraft() }
    let format = localized(self.format)
    let formatted = format.format(value.wrappedValue)
    if formatted != draft.formatted { draft.text = nil }
    PocketElement(.formattedField, title + "\0" + (draft.text ?? formatted)) { event in
      guard event.phase == 1 else {
        draft.text = nil
        return
      }
      draft.text = inputText
      if let parsed = try? format.parseStrategy.parse(inputText) {
        value.wrappedValue = parsed
      }
      draft.formatted = format.format(value.wrappedValue)
    }.emit(parent, key)
  }
}

extension TextField where Label == Group {
  init<F: ParseableFormatStyle>(_ title: String, value: Binding<F.FormatInput>, format: F, prompt:Text? = nil)
  where F.FormatOutput == String {
    self.init(configuration:FormattedField(title: fieldLabel(title,prompt), value: value, format: format))
  }
}

// Match iPhone word width in generated layout arithmetic. An explicitly
// fixed-width input keeps the original wrapping behavior.
func pocketLayoutWord(_ value: Int) -> Int64 { Int64(value) }
func pocketLayoutWord(_ value: UInt) -> UInt64 { UInt64(value) }
func pocketLayoutWord<T:FixedWidthInteger>(_ value: T) -> T { value }
