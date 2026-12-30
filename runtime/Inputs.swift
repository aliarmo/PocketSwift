enum UIKeyboardType: String {
  static var alphabet:Self{.asciiCapable}
  case `default`, asciiCapable, numbersAndPunctuation, URL, numberPad, phonePad, namePhonePad
  case emailAddress, decimalPad, twitter, webSearch, asciiCapableNumberPad
}
enum TextInputAutocapitalization: String { case never, words, sentences, characters }
enum UITextAutocapitalizationType: String {case none, words, sentences, characters}
enum UITextContentType:String {
  case name,namePrefix,givenName,middleName,familyName,nameSuffix,nickname,jobTitle,organizationName
  case location,fullStreetAddress,streetAddressLine1,streetAddressLine2,addressCity,addressState,addressCityAndState
  case sublocality,countryName,postalCode,telephoneNumber,emailAddress,URL,creditCardNumber,username,password
  case newPassword,oneTimeCode,birthdate,birthdateDay,birthdateMonth,birthdateYear,shipmentTrackingNumber,flightNumber
}
enum SubmitLabel: String { case done, go, send, join, route, search, `return`, next, `continue` }
struct SubmitTriggers:OptionSet {
  let rawValue:Int
  static let text=Self(rawValue:1), search=Self(rawValue:2)
}

func fieldLabel(_ title:String,_ prompt:Text?)->String {
  var leaf=prompt
  while let current=leaf, current.kind != .text {leaf = current.children as? Text}
  return title + (leaf.map{"\u{1f}"+$0.value} ?? "")
}
struct ButtonBorderShape:Hashable {
  let rawValue:String
  static let automatic=Self(rawValue:"automatic"),capsule=Self(rawValue:"capsule")
  static let circle=Self(rawValue:"circle"),roundedRectangle=Self(rawValue:"roundedRectangle")
  static func roundedRectangle(radius:CGFloat)->Self{Self(rawValue:"roundedRectangle \(max(0,radius))")}
}
enum ScrollDismissesKeyboardMode:String {case automatic,immediately,interactively,never}
enum TextSelectability:String {case enabled,disabled}
enum TextTruncationMode:String {case head,middle,tail}
enum AccessibilityChildBehavior:String {case combine,contain,ignore}
enum AccessibilityActionKind:String {case magicTap="Magic Tap",escape="Escape",`default`="Activate"}
struct AccessibilityTraits:OptionSet{
  let rawValue:Int
  static let isButton=Self(rawValue:1)
  static let isSelected=Self(rawValue:2)
  static let isHeader=Self(rawValue:4)
  static let isLink=Self(rawValue:8)
  static let isImage=Self(rawValue:16)
  static let isStaticText=Self(rawValue:32)
  static let startsMediaSession=Self(rawValue:64)
  static let isModal=Self(rawValue:128)
  static let updatesFrequently=Self(rawValue:256)
  static let isSummaryElement=Self(rawValue:512)
  static let allowsDirectInteraction=Self(rawValue:1024)
}
enum AccessibilityHeadingLevel:Int {case unspecified,h1,h2,h3,h4,h5,h6}
extension EnvironmentValues {
  var accessibilityLargeContentViewerEnabled:Bool {dynamicTypeSize.isAccessibilitySize}
}
extension TextField where Label == Group {
  // Older SwiftUI text fields report begin/end editing separately from Return.
  init(_ title: String, text: Binding<String>, onCommit: @escaping () -> Void) {
    self.init(configuration: TextField(title,text:text).onSubmit(onCommit))
  }
  init(_ title: String, text: Binding<String>, onEditingChanged: @escaping (Bool) -> Void,
       onCommit: (() -> Void)? = nil) {
    let field = TextField(title,text:text)
    let editing = PocketElement(.submit,"editing",field) { event in onEditingChanged(event.x != 0) }
    if let onCommit { self.init(configuration:editing.onSubmit(onCommit)) }
    else { self.init(configuration:editing) }
  }
  init(_ title: String, text: Binding<String>, prompt: Text? = nil, axis: Axis = .horizontal) {
    let label = fieldLabel(title,prompt)
    let field=PocketElement(axis == .horizontal ? .field : .editor,
      label+"\0"+text.wrappedValue){_ in text.wrappedValue=inputText}
    self.init(configuration:axis == .horizontal ? field:PocketElement(.effect,"multilineField",field))
  }
}

func RoundedBorderTextFieldStyle() -> SystemTextFieldStyle { .roundedBorder }
func PlainTextFieldStyle() -> SystemTextFieldStyle { .plain }
func PlainButtonStyle() -> SystemButtonStyle { .plain }
func BorderlessButtonStyle() -> SystemButtonStyle { .borderless }
func BorderedProminentButtonStyle() -> SystemButtonStyle { .borderedProminent }

extension View {
  func imageScale(_ scale: Image.Scale) -> PocketElement {
    let factor = scale == .small ? 0.75 : scale == .large ? 1.33 : 1
    return PocketElement(.effect,"imageScale \(factor)",self)
  }
  func accessibilityAdjustableAction(_ action:@escaping(AccessibilityAdjustmentDirection)->Void)->PocketElement{
    PocketElement(.effect,"adjustable",self){event in action(event.x>0 ? .increment:.decrement)}
  }
  func accessibilityAction(_ kind:AccessibilityActionKind,_ action:@escaping()->Void)->PocketElement{
    accessibilityAction(named:kind.rawValue,action)
  }
  func accessibilityRemoveTraits(_ traits:AccessibilityTraits)->PocketElement{
    PocketElement(.effect,"removeTraits \(traits.rawValue)",self)
  }
  func accessibilityAction(named name:Text,_ action:@escaping ()->Void)->PocketElement{
    accessibilityAction(named:controlTitle(name),action)
  }
  func accessibilityAction(named name:String,_ action:@escaping ()->Void)->PocketElement{
    PocketElement(.effect,"accessAction "+name,self){_ in action()}
  }
  func accessibilityActions(@ViewBuilder _ actions:()->Group)->some View {
    contextMenu(menuItems:actions)
  }
  func accessibilityIgnoresInvertColors(_ active:Bool=true)->some View {
    environment(\.accessibilityInvertColors,active ? false:environmentValues.accessibilityInvertColors)
  }
  func help(_ text:String)->PocketElement { PocketElement(.effect,"help "+text,self) }
  func help(_ text:Text)->PocketElement { help(text.value) }
  func accessibilityAction(_ action:@escaping ()->Void)->PocketElement{
    PocketElement(.effect,"accessDefault",self){_ in action()}
  }
  func accessibilityHint(_ text:String)->PocketElement{PocketElement(.effect,"accessHint "+text,self)}
  @_disfavoredOverload func accessibilityHint(_ key:LocalizedStringKey)->PocketElement{accessibilityHint(key.resolved)}
  func accessibility(label:Text)->PocketElement{accessibilityLabel(label)}
  func accessibility(hint:Text)->PocketElement{accessibilityHint(hint)}
  func accessibility(value:Text)->PocketElement{accessibilityValue(value)}
  func accessibility(hidden:Bool)->PocketElement{accessibilityHidden(hidden)}
  // Keep the visible controls for platforms without a VoiceOver rotor.
  func accessibility(sortPriority:Double)->Self{self}
  func accessibilityRotor<R:RandomAccessCollection>(_ title:String,entries:R,entryLabel:KeyPath<R.Element,String>)->Self{self}
  func accessibilityRepresentation(@ViewBuilder _ representation:()->Group)->Self{self}
  func accessibilityHint(_ text:PocketElement)->PocketElement{accessibilityHint(text.value)}
  func autocapitalization(_ type:UITextAutocapitalizationType)->PocketElement{
    PocketElement(.inputOptions,"autocapitalize "+type.rawValue,self)
  }
  // A preview must never solicit credentials from the browser's autofill store.
  func textContentType(_ type:UITextContentType?)->PocketElement{
    PocketElement(.inputOptions,"data-content-type "+(type?.rawValue ?? "unspecified"),self)
  }
  func accessibilityValue(_ value:String)->PocketElement{PocketElement(.effect,"accessValue "+value,self)}
  func accessibilityValue(_ value:PocketElement)->PocketElement{accessibilityValue(value.value)}
  func truncationMode(_ mode:TextTruncationMode)->PocketElement{PocketElement(.effect,"truncate "+mode.rawValue,self)}
  func allowsTightening(_ flag:Bool)->PocketElement{PocketElement(.effect,"tighten \(flag ? 1:0)",self)}
  func colorInvert()->PocketElement{PocketElement(.effect,"invert 1",self)}
  func scrollDismissesKeyboard(_ mode:ScrollDismissesKeyboardMode)->PocketElement{
    PocketElement(.effect,"scrollDismiss \(mode.rawValue)",self)
  }
  func textSelection(_ value:TextSelectability)->PocketElement{
    PocketElement(.effect,"selectable \(value.rawValue)",self)
  }
  func listRowSeparator(_ visibility:Visibility,edges:Edge.Set = .vertical)->PocketElement{
    PocketElement(.effect,"separator \(visibility == .hidden ? "hidden":"visible") \(edges.rawValue)",self)
  }
  func listSectionSeparator(_ visibility:Visibility,edges:Edge.Set = .vertical)->PocketElement{
    listRowSeparator(visibility,edges:edges)
  }
  func listRowSeparatorTint(_ color:Color?,edges:Edge.Set = .vertical)->PocketElement{
    PocketElement(.effect,"separatorTint "+(color?.rawValue ?? ""),self)
  }
  func accessibilityElement(children:AccessibilityChildBehavior = .ignore)->PocketElement{
    PocketElement(.effect,"accessible \(children.rawValue)",self)
  }
  func accessibilityAddTraits(_ traits:AccessibilityTraits)->PocketElement{
    PocketElement(.effect,"traits \(traits.rawValue)",self)
  }
  func accessibilityHeading(_ level:AccessibilityHeadingLevel)->PocketElement{
    PocketElement(.effect,"traits \(4 | level.rawValue << 12)",self)
  }
  func lineLimit(_ range:ClosedRange<Int>)->PocketElement{
    PocketElement(.effect,"lines \(max(1,range.lowerBound)) \(max(1,range.upperBound))",self)
  }
  func lineLimit(_ count: Int, reservesSpace: Bool) -> PocketElement {
    reservesSpace ? lineLimit(count...count) : lineLimit(count)
  }
  func buttonBorderShape(_ shape: ButtonBorderShape) -> PocketElement {
    PocketElement(.buttonStyle, "shape-" + shape.rawValue, self)
  }
  func accentColor(_ color: Color?) -> PocketElement { tint(color ?? .accentColor) }
  func keyboardType(_ type: UIKeyboardType) -> PocketElement {
    let mode: String
    switch type {
    case .decimalPad: mode = "decimal"
    case .numberPad, .asciiCapableNumberPad: mode = "numeric"
    case .phonePad, .namePhonePad: mode = "tel"
    case .URL: mode = "url"
    case .emailAddress: mode = "email"
    case .webSearch: mode = "search"
    default: mode = "text"
    }
    return PocketElement(.inputOptions, "inputmode " + mode, self)
  }
  func textInputAutocapitalization(_ setting: TextInputAutocapitalization?) -> PocketElement {
    PocketElement(.inputOptions, "autocapitalize " + (setting?.rawValue ?? "sentences"), self)
  }
  func autocorrectionDisabled(_ disabled: Bool = true) -> PocketElement {
    PocketElement(.inputOptions, disabled ? "autocorrect off" : "autocorrect on", self)
  }
  func disableAutocorrection(_ disable: Bool?) -> PocketElement { autocorrectionDisabled(disable ?? false) }
  func submitLabel(_ label: SubmitLabel) -> PocketElement {
    PocketElement(.inputOptions, "enterkeyhint " + label.rawValue, self)
  }
  func accessibilityIdentifier(_ identifier: String) -> PocketElement {
    PocketElement(.accessibility, "identifier " + identifier, self)
  }
}
