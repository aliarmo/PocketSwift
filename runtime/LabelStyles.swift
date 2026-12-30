struct LabelStyleConfiguration {
  typealias Title = Group
  typealias Icon = Group
  let title: Title
  let icon: Icon
}
@MainActor @preconcurrency protocol LabelStyle {
  associatedtype Body: View
  typealias Configuration = LabelStyleConfiguration
  @ViewBuilder func makeBody(configuration: Configuration) -> Body
}
private typealias LabelPresenter = (LabelStyleConfiguration) -> any View
private var currentLabelStyle: LabelPresenter?
private struct LabelScope: Primitive {
  let view: any View
  let style: LabelPresenter?
  func emit(_ parent: UInt32, _ key: UInt64) {
    let previous=currentLabelStyle
    currentLabelStyle=style
    defer { currentLabelStyle=previous }
    view.emit(parent,path(key,0x1520))
  }
}
func Label(_ configuration: LabelStyleConfiguration) -> PocketElement {
  PocketElement(.h,"6 center label",Group([configuration.icon,configuration.title]))
}
func styledLabel(_ element: PocketElement, _ parent: UInt32, _ key: UInt64) -> Bool {
  guard let style=currentLabelStyle, element.value == "6 center label",
        let group=element.children as? Group, group.children.count==2,
        let icon=group.children[0] as? Group, let title=group.children[1] as? Group else { return false }
  currentLabelStyle=nil
  defer { currentLabelStyle=style }
  style(LabelStyleConfiguration(title:title,icon:icon)).emit(parent,path(key,0x1521))
  return true
}
enum SystemLabelStyle: String { case automatic, iconOnly, titleOnly, titleAndIcon }
struct TitleOnlyLabelStyle:LabelStyle {
  static var titleOnly:Self{Self()}
  func makeBody(configuration:Configuration)->Group{configuration.title}
}
struct IconOnlyLabelStyle:LabelStyle {
  static var iconOnly:Self{Self()}
  func makeBody(configuration:Configuration)->some View{
    configuration.icon.accessibilityLabel(controlTitle(configuration.title))
  }
}
struct TitleAndIconLabelStyle:LabelStyle {
  static var titleAndIcon:Self{Self()}
  static var automatic:Self{Self()}
  func makeBody(configuration:Configuration)->some View{Label(configuration)}
}
typealias DefaultLabelStyle=TitleAndIconLabelStyle
extension View {
  func labelStyle(_ style: SystemLabelStyle) -> PocketElement {
    PocketElement(.effect,"label "+style.rawValue,LabelScope(view:self,style:nil))
  }
  func labelStyle<S:LabelStyle>(_ style:S) -> some View {
    LabelScope(view:self,style:{ style.makeBody(configuration:$0) })
  }
}
