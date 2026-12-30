struct ButtonStyleConfiguration {
  typealias Label=Group
  let label:Label
  let isPressed:Bool
  var role:ButtonRole?
}
@MainActor @preconcurrency protocol ButtonStyle {
  associatedtype Body:View
  typealias Configuration=ButtonStyleConfiguration
  @ViewBuilder func makeBody(configuration:Configuration)->Body
}

enum SystemButtonStyle:String {
  case automatic,plain,bordered, borderless, glass
  case borderedProminent="prominent",glassProminent="prominentGlass"
}
private typealias Styler=(ButtonStyleConfiguration)->any View
private var presenter:Styler?
struct PrimitiveButtonStyleConfiguration {
  typealias Label=Group
  let label:Label
  let role:ButtonRole?
  let action:()->Void
  func trigger(){action()}
}
@MainActor @preconcurrency protocol PrimitiveButtonStyle {
  associatedtype Body:View
  typealias Configuration=PrimitiveButtonStyleConfiguration
  @ViewBuilder func makeBody(configuration:Configuration)->Body
}
struct BorderedButtonStyle:PrimitiveButtonStyle {
  func makeBody(configuration:Configuration)->some View{
    Button(configuration).buttonStyle(.bordered)
  }
}
func Button(_ configuration:PrimitiveButtonStyleConfiguration)->PocketElement{
  Button(action:configuration.trigger){configuration.label}
}
private typealias PrimitiveStyler=(PrimitiveButtonStyleConfiguration)->any View
private var primitivePresenter:PrimitiveStyler?
private struct ButtonScope:Primitive {
  let content:any View
  var style:Styler?=nil
  var primitive:PrimitiveStyler?=nil
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=presenter
    let previousPrimitive=primitivePresenter
    presenter=style
    primitivePresenter=primitive
    defer{presenter=previous;primitivePresenter=previousPrimitive}
    content.emit(parent,SwiftUI.path(key,81))
  }
}
private final class ButtonPress{var active=false}

func styledButton(_ button:PocketElement,_ parent:UInt32,_ key:UInt64)->Bool{
  if let primitive=primitivePresenter{
    primitivePresenter=nil
    defer{primitivePresenter=primitive}
    let label=button.children.map{Group([$0])} ?? Group([Text(verbatim:button.value)])
    let configuration=PrimitiveButtonStyleConfiguration(label:label,role:nil){
      button.action?(Event(phase:0,x:0,y:0,startX:0,startY:0))
    }
    primitive(configuration).emit(parent,SwiftUI.path(key,84))
    return true
  }
  guard let style=presenter else{return false}
  presenter=nil
  defer{presenter=style}
  let state=retainObject(SwiftUI.path(key,83)){ButtonPress()}
  let label=button.children.map{Group([$0])} ?? Group([Text(verbatim:button.value)])
  let result=style(.init(label:label,isPressed:state.active))
  let trigger=PocketElement(.button,"",result){event in
    if event.phase==20 {state.active=event.x>0}
    else {state.active=false;button.action?(event)}
  }
  PocketElement(.buttonStyle,"custom",trigger).emit(parent,key)
  return true
}
extension View {
  func buttonStyle(_ style:SystemButtonStyle)->PocketElement{PocketElement(.buttonStyle,style.rawValue,self)}
  func buttonStyle<S:ButtonStyle>(_ style:S)->some View {
    ButtonScope(content:self,style:{style.makeBody(configuration:$0)})
  }
  func buttonStyle<S:PrimitiveButtonStyle>(_ style:S)->some View {
    ButtonScope(content:self,primitive:{style.makeBody(configuration:$0)})
  }
}
