// Dynamic properties are attached to their owner before Swift evaluates body.
// Only StateObject owns the instance. Replacing a model in a parent must be
// visible to both observed children and environment lookups on the next pass.
@propertyWrapper struct ObservedObject<Model: ObservableObject> {
  var wrappedValue: Model
  var projectedValue: Binding<Model> {
    Binding(get: { wrappedValue }, set: { _ in })
  }
}

var provided: [ObjectIdentifier: AnyObject] = [:]
@propertyWrapper final class EnvironmentObject<Model: ObservableObject>: Slot {
  private var model: Model?
  func attach(_ key: UInt64) {
    model = provided[ObjectIdentifier(Model.self)] as? Model
  }
  var wrappedValue: Model {
    guard let model else { fatalError("No environmentObject supplied for \(Model.self)") }
    return model
  }
  var projectedValue: Binding<Model> { Binding(get: { self.wrappedValue }, set: { _ in }) }
}
private struct Provider<Model: AnyObject>: Primitive {
  let content: any View
  let model: Model
  func emit(_ parent: UInt32, _ key: UInt64) {
    let id = ObjectIdentifier(Model.self)
    let original = provided[id]
    provided[id] = model
    defer { provided[id] = original }
    content.emit(parent, path(key, 5))
  }
}
private struct OwnedProvider<Model:ObservableObject>:Primitive {
  let content:any View
  let make:()->Model
  func emit(_ parent:UInt32,_ key:UInt64){
    let model=retainObject(path(key,23),make)
    Provider(content:content,model:model).emit(parent,key)
  }
}
extension View {
  func _pocketOwnedEnvironment<Model:ObservableObject>(_ make:@autoclosure @escaping ()->Model)->some View{
    OwnedProvider(content:self,make:make)
  }
  func environment<Model:AnyObject>(_ model:Model) -> some View {
    Provider(content:self,model:model)
  }
  func environmentObject<Model: ObservableObject>(_ model: Model) -> some View {
    Provider(content: self, model: model)
  }
}

typealias AccessibilityFocusState<Value:Hashable> = FocusState<Value>
@propertyWrapper struct FocusState<Value: Hashable>: Slot {
  private let state: State<Value>
  init() where Value == Bool { state = State(wrappedValue: false) }
  init() where Value: ExpressibleByNilLiteral { state = State(wrappedValue: nil) }
  var wrappedValue: Value {
    get { state.wrappedValue }
    nonmutating set { state.wrappedValue = newValue }
  }
  var projectedValue: Binding<Value> { state.projectedValue }
  func attach(_ key: UInt64) { state.attach(key) }
}
extension View {
  func focused(_ binding: Binding<Bool>) -> PocketElement {
    PocketElement(.focus, binding.wrappedValue ? "1" : "0", self) { event in
      binding.wrappedValue = event.x == 1
    }
  }
  func accessibilityFocused(_ binding:Binding<Bool>)->PocketElement{
    PocketElement(.focus,binding.wrappedValue ? "access 1":"access 0",self){event in binding.wrappedValue=event.x==1}
  }
  func accessibilityFocused<Value:Hashable>(_ binding:Binding<Value?>,equals value:Value)->PocketElement{
    PocketElement(.focus,binding.wrappedValue==value ? "access 1":"access 0",self){event in
      if event.x==1{binding.wrappedValue=value}else if binding.wrappedValue==value{binding.wrappedValue=nil}
    }
  }
  func focused<Value: Hashable>(_ binding: Binding<Value?>, equals value: Value) -> PocketElement {
    PocketElement(.focus, binding.wrappedValue == value ? "1" : "0", self) { event in
      if event.x == 1 {
        binding.wrappedValue = value
      } else if binding.wrappedValue == value {
        binding.wrappedValue = nil
      }
    }
  }
}

func Stepper(_ title:String,onIncrement:(()->Void)?,onDecrement:(()->Void)?)->PocketElement{
  Stepper(label:{Text(title)},onIncrement:onIncrement,onDecrement:onDecrement)
}
func Stepper(@ViewBuilder label:()->Group,onIncrement:(()->Void)?,onDecrement:(()->Void)?)->PocketElement{
  HStack {
    HStack { label() }.frame(maxWidth: .infinity, alignment: .leading)
    Button("−"){onDecrement?()}.buttonStyle(.bordered).disabled(onDecrement==nil)
    Button("+"){onIncrement?()}.buttonStyle(.bordered).disabled(onIncrement==nil)
  }
}
func Stepper<Value: Strideable>(
  _ title:String,value:Binding<Value>,step:Value.Stride=1,onEditingChanged:@escaping (Bool)->Void={_ in}
)->PocketElement{
  Stepper(value:value,step:step,onEditingChanged:onEditingChanged){Text(title)}
}
func Stepper<Value: Strideable>(
  value:Binding<Value>,step:Value.Stride=1,onEditingChanged:@escaping (Bool)->Void={_ in},
  @ViewBuilder label:()->Group
)->PocketElement{
  func change(_ delta:Value.Stride){
    onEditingChanged(true)
    value.wrappedValue=value.wrappedValue.advanced(by:delta)
    onEditingChanged(false)
  }
  return Stepper(label:label,onIncrement:{change(step)},onDecrement:{change(-step)})
}
func Stepper<Value: Strideable>(
  _ title: String, value: Binding<Value>, in bounds: ClosedRange<Value>, step: Value.Stride = 1
) -> PocketElement {
  Stepper(value: value, in: bounds, step: step) { Text(title) }
}
func Stepper<Value: Strideable>(
  value: Binding<Value>, in bounds: ClosedRange<Value>, step: Value.Stride = 1,
  @ViewBuilder label: () -> Group
) -> PocketElement {
  let current = value.wrappedValue
  let down = current > bounds.lowerBound && current.distance(to: bounds.lowerBound) <= -step
  let up = current < bounds.upperBound && current.distance(to: bounds.upperBound) >= step
  return HStack {
    HStack { label() }.frame(maxWidth: .infinity, alignment: .leading)
    Button("−") { if down { value.wrappedValue = current.advanced(by: -step) } }.buttonStyle(
      .bordered
    ).disabled(!down)
    Button("+") { if up { value.wrappedValue = current.advanced(by: step) } }.buttonStyle(.bordered)
      .disabled(!up)
  }
}
struct DisclosureGroup: View {
  let label:Group
  let content: Group
  let external: Binding<Bool>?
  @State private var expanded = false
  init(_ title: String, isExpanded: Binding<Bool>? = nil, @ViewBuilder content: () -> Group) {
    self.init(isExpanded:isExpanded,content:content,label:{Text(title)})
  }
  init(isExpanded:Binding<Bool>?=nil,@ViewBuilder content:()->Group,@ViewBuilder label:()->Group){
    self.label=label()
    self.content = content()
    self.external = isExpanded
  }
  var body: some View {
    let open = external ?? $expanded
    VStack(alignment: .leading) {
      Button {
        open.wrappedValue.toggle()
      } label: {
        HStack {
          label
          Spacer()
          Image(systemName: "chevron.right").rotationEffect(.degrees(open.wrappedValue ? 90 : 0))
        }
      }
      if open.wrappedValue { content }
    }
  }
}

enum SystemTextFieldStyle: String {
  case automatic, plain, roundedBorder
  static var bordered:Self{.roundedBorder}
}
enum TextInputBorderShape:String {case roundedRectangle,capsule}
extension View {
  func textInputBorderShape(_ shape:TextInputBorderShape)->PocketElement{
    PocketElement(.effect,"fieldShape "+shape.rawValue,self)
  }
  func textFieldStyle(_ style: SystemTextFieldStyle) -> PocketElement {
    PocketElement(.buttonStyle, "field-" + style.rawValue, self)
  }
  func textFieldStyle<S:TextFieldStyle>(_ style:S)->some View {
    FieldScope(content:self,style:{style._body(configuration:TextField(configuration:$0))})
  }
}

struct TextField<Label:View>:Primitive {
  let configuration:any View
  func emit(_ parent:UInt32,_ key:UInt64){configuration.emit(parent,key)}
}
@MainActor @preconcurrency protocol TextFieldStyle {
  associatedtype Body: View
  typealias _Label = Group
  @ViewBuilder func _body(configuration:TextField<_Label>)->Body
}
private typealias FieldStyler=(PocketElement)->any View
private var fieldStyler:FieldStyler?
private struct FieldScope:Primitive {
  let content:any View
  let style:FieldStyler
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=fieldStyler
    fieldStyler=style
    defer{fieldStyler=previous}
    content.emit(parent,SwiftUI.path(key,87))
  }
}
func styledField(_ field:PocketElement,_ parent:UInt32,_ key:UInt64)->Bool{
  guard let style=fieldStyler else{return false}
  fieldStyler=nil
  defer{fieldStyler=style}
  style(field).emit(parent,key)
  return true
}
