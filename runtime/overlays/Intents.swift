#sourceLocation(file:"PocketSwift+AppIntents.swift",line:1)
// App-owned values can be queried and invoked inside this worker. There is
// no OS dispatcher, shared Siri database, session or privilege escalation.
struct IntentDescription: ExpressibleByStringLiteral {
  let text:String
  init(_ text:String){self.text=text}
  init(stringLiteral value:String){self.init(value)}
}
struct IntentDialog: ExpressibleByStringLiteral,ExpressibleByStringInterpolation {
  let text:String
  init(_ text:String){self.text=text}
  init(stringLiteral value:String){self.init(value)}
}
struct TypeDisplayRepresentation: ExpressibleByStringLiteral {
  let name:String
  init(name:String){self.name=name}
  init(stringLiteral value:String){self.init(name:value)}
}
struct DisplayRepresentation: ExpressibleByStringLiteral {
  struct Image {let systemName:String}
  let title:String
  let subtitle:String?
  let image:Image?
  init(title:String,subtitle:String?=nil,image:Image?=nil){self.title=title; self.subtitle=subtitle; self.image=image}
  init(stringLiteral value:String){self.init(title:value)}
}
protocol AppEntity: Identifiable {
  associatedtype Query:EntityQuery where Query.Entity == Self
  static var defaultQuery:Query {get}
  static var typeDisplayRepresentation:TypeDisplayRepresentation {get}
  var displayRepresentation:DisplayRepresentation {get}
}
protocol EntityQuery {
  associatedtype Entity:AppEntity
  func entities(for identifiers:[Entity.ID])async throws->[Entity]
}
protocol IntentResult {}
protocol ReturnsValue<Value>: IntentResult {
  associatedtype Value
  var value:Value{get}
}
struct PocketReturnedValue<T>:ReturnsValue{let value:T}
extension IntentResult {
  static func result<T>(value:T)->Self where Self==PocketReturnedValue<T>{Self(value:value)}
}
typealias Property<Value> = Parameter<Value>
protocol ProvidesDialog:IntentResult { var dialog:IntentDialog?{get} }
struct PocketIntentResult: ProvidesDialog {
  let dialog:IntentDialog?
}
extension IntentResult where Self==PocketIntentResult {
  static func result(dialog:IntentDialog?=nil)->Self{Self(dialog:dialog)}
}
protocol AppIntent {
  associatedtype PerformResult:IntentResult
  func perform()async throws->PerformResult
}
protocol LiveActivityIntent:AppIntent {}
// A previewed intent button runs in this app's isolated worker, without
// registering a shortcut or writing to the system widget configuration.
func Button<I:AppIntent>(intent:I,@ViewBuilder label:()->Group)->PocketElement{
  Button(action:{_Concurrency.Task{_ = try? await intent.perform()}},label:label)
}
extension AppIntent {
  typealias Summary=PocketIntentSummary<Self>
}
@propertyWrapper struct Parameter<Value> {
  let title:String
  let description:String?
  let requestValueDialog:IntentDialog?
  private var value:Value?
  init(title:String,description:String?=nil,default initial:Value?=nil,requestValueDialog:IntentDialog?=nil){
    self.title=title
    self.description=description
    self.requestValueDialog=requestValueDialog
    self.value=initial
  }
  var wrappedValue:Value{
    get {
      guard let value else{preconditionFailure("Supply a value for intent parameter "+title+" before calling perform().")}
      return value
    }
    set {value=newValue}
  }
  var projectedValue:Self{self}
}
protocol ParameterSummary {}
struct PocketIntentSummary<Root>: ParameterSummary, ExpressibleByStringInterpolation {
  enum Part {case literal(String),parameter(PartialKeyPath<Root>)}
  struct StringInterpolation:StringInterpolationProtocol {
    var parts:[Part]=[]
    init(literalCapacity:Int,interpolationCount:Int){parts.reserveCapacity(interpolationCount*2+1)}
    mutating func appendLiteral(_ text:String){parts.append(.literal(text))}
    mutating func appendInterpolation<Value>(_ key:KeyPath<Root,Parameter<Value>>){parts.append(.parameter(key))}
  }
  let parts:[Part]
  init(stringLiteral value:String){parts=[.literal(value)]}
  init(stringInterpolation value:StringInterpolation){parts=value.parts}
  init(_ summary:Self){self=summary}
  init(_ summary:Self,@PocketIntentParameters<Root> parameters:()->[PartialKeyPath<Root>]){
    parts=summary.parts+parameters().map(Part.parameter)
  }
}
@resultBuilder enum PocketIntentParameters<Root>{
  static func buildExpression<V>(_ key:KeyPath<Root,Parameter<V>>)->PartialKeyPath<Root>{key}
  static func buildBlock(_ keys:PartialKeyPath<Root>...)->[PartialKeyPath<Root>]{keys}
}

protocol ShowsSnippetView: IntentResult { var snippet:Group {get} }
struct SnippetIntentResult: ShowsSnippetView { let snippet:Group }
extension IntentResult where Self == SnippetIntentResult {
  static func result<V:View>(view:V) -> Self { Self(snippet:Group([view])) }
}
protocol AppEnum: Hashable {
  static var typeDisplayRepresentation:TypeDisplayRepresentation {get}
  static var caseDisplayRepresentations:[Self:DisplayRepresentation] {get}
}
struct AppShortcutPhrase<Intent:AppIntent>: ExpressibleByStringInterpolation {
  enum Token { case applicationName }
  struct StringInterpolation:StringInterpolationProtocol {
    var text=""
    init(literalCapacity:Int,interpolationCount:Int){text.reserveCapacity(literalCapacity)}
    mutating func appendLiteral(_ value:String){text+=value}
    mutating func appendInterpolation(_ token:Token){text+="{App}"}
    mutating func appendInterpolation<Value>(_ path:KeyPath<Intent,Parameter<Value>>){text+="{Parameter}"}
  }
  let text:String
  init(stringLiteral value:String){text=value}
  init(stringInterpolation input:StringInterpolation){text=input.text}
}
struct AppShortcut {
  let intent:any AppIntent
  let phrases:[String]
  let shortTitle:String?
  let systemImageName:String?
  init<I:AppIntent>(intent:I,phrases:[AppShortcutPhrase<I>],shortTitle:String?=nil,systemImageName:String?=nil){
    self.intent=intent
    self.phrases=phrases.map(\.text)
    self.shortTitle=shortTitle
    self.systemImageName=systemImageName
  }
}
@resultBuilder enum AppShortcutsBuilder {
  static func buildBlock(_ values:AppShortcut...) -> [AppShortcut] {values}
}
protocol AppShortcutsProvider {
  @AppShortcutsBuilder static var appShortcuts:[AppShortcut] {get}
}
extension AppShortcutsProvider {
  // Evaluate the app's current descriptors locally. The preview has no
  // system shortcut database or Siri registration service.
  static func updateAppShortcutParameters(){_ = appShortcuts}
}
struct SiriTipView: View {
  var presented:Binding<Bool>?
  init<I:AppIntent>(intent:I,isVisible:Binding<Bool>?=nil){presented=isVisible}
  var body:some View {
    if presented?.wrappedValue != false {
      HStack {
        Text("Siri shortcuts require iOS").foregroundStyle(.secondary).font(.footnote)
        if let presented { Button("Dismiss"){presented.wrappedValue=false} }
      }
    }
  }
}
