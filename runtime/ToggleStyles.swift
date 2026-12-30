struct ToggleStyleConfiguration:Primitive {
  typealias Label=Group
  let label:Label
  @Binding var isOn:Bool
  // System toggles carry their text and action in the existing record.
  // Only custom styles need the original label and writable binding.
  func emit(_ parent:UInt32,_ key:UInt64){}
}
func pocketToggle(_ title:String,_ state:Binding<Bool>,_ label:Group?=nil)->PocketElement{
  let config=ToggleStyleConfiguration(label:label ?? Group([Text(verbatim:title)]),isOn:state)
  return PocketElement(.toggle,(state.wrappedValue ? "1":"0")+title,config){_ in state.wrappedValue.toggle()}
}
@MainActor @preconcurrency protocol ToggleStyle {
  associatedtype Body:View
  typealias Configuration=ToggleStyleConfiguration
  @ViewBuilder func makeBody(configuration:Configuration)->Body
}
private typealias TogglePresenter=(ToggleStyleConfiguration)->any View
private var currentToggleStyle:TogglePresenter?
private struct ToggleScope:Primitive {
  let content:any View
  let style:TogglePresenter?
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=currentToggleStyle
    currentToggleStyle=style
    defer{currentToggleStyle=previous}
    content.emit(parent,path(key,0x1514))
  }
}
func styledToggle(_ element:PocketElement,_ parent:UInt32,_ key:UInt64)->Bool{
  guard let style=currentToggleStyle,let config=element.children as? ToggleStyleConfiguration else{return false}
  currentToggleStyle=nil
  defer{currentToggleStyle=style}
  style(config).emit(parent,path(key,0x1515))
  return true
}
enum SystemToggleStyle {case automatic,`switch`,button}
struct SwitchToggleStyle {var tint:Color?;init(tint:Color?=nil){self.tint=tint}}
extension View {
  func toggleStyle<S:ToggleStyle>(_ style:S)->some View{
    ToggleScope(content:self,style:{style.makeBody(configuration:$0)})
  }
  func toggleStyle(_ style:SystemToggleStyle)->some View{
    ToggleScope(content:self,style:style == .button ? { config in
      Button(action:{config.isOn.toggle()}){config.label}.buttonStyle(.bordered).opacity(config.isOn ? 1:0.65)
    }:nil)
  }
  func toggleStyle(_ style:SwitchToggleStyle)->some View{
    ToggleScope(content:self,style:nil).tint(style.tint ?? .accentColor)
  }
}
