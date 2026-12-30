enum Prominence: String { case standard, increased }
enum FormStyle: String { case automatic, grouped, columns }
enum ToolbarRole: String { case automatic, browser, editor, navigationStack }
struct ToolbarTitleMenu: ToolbarContent {
  let choices: Group
  init(@ViewBuilder content: () -> Group) { choices = content() }
  var body: some View {
    ToolbarItem(placement:.principal) {
      Menu { choices } label: { Image(systemName:"chevron.down.circle") }
    }
  }
}

extension View {
  func listItemTint(_ color: Color?) -> PocketElement { tint(color ?? .accentColor) }
  func layoutPriority(_ priority: Double) -> PocketElement {
    PocketElement(.effect,"layoutPriority \(priority)",self)
  }
  func formStyle(_ style: FormStyle) -> PocketElement {
    PocketElement(.effect,"formStyle "+style.rawValue,self)
  }
  func headerProminence(_ prominence: Prominence) -> PocketElement {
    PocketElement(.effect,"headerProminence "+prominence.rawValue,self)
  }
  func toolbarRole(_ role: ToolbarRole) -> PocketElement {
    PocketElement(.effect,"toolbarRole "+role.rawValue,self)
  }
  func badge(_ count: Int) -> PocketElement { badge(count == 0 ? nil : Text(verbatim:String(count))) }
  func badge(_ string: String?) -> PocketElement { badge(string.map { Text(verbatim:$0) }) }
  func badge(_ text: Text?) -> PocketElement {
    guard let text else {return PocketElement(.effect,"emptyBadge",self)}
    return HStack(spacing:8) {
      self
      Spacer()
      text.font(.subheadline).foregroundStyle(.secondary)
    }
  }
  func background() -> PocketElement { background(InheritedBackground(shape:"rect")) }
  func background<S: Shape>(in shape:S) -> PocketElement {
    background(InheritedBackground(shape:shape.shape))
  }
  func backgroundStyle<S: ShapeStyle>(_ style:S) -> some View {
    environment(\.backgroundPaint,AnyShapeStyle(style))
  }
  func containerShape<S: Shape>(_ shape:S) -> some View {
    environment(\.relativeShape,shape.shape)
  }
  func foregroundStyle<A:ShapeStyle,B:ShapeStyle,C:ShapeStyle>(_ primary:A,_ secondary:B,_ tertiary:C) -> PocketElement {
    foregroundStyle(primary,secondary)
  }
  @_disfavoredOverload func navigationTitle(_ title: LocalizedStringKey) -> some View {
    navigationTitle(title.resolved)
  }
}

protocol InsettableShape: Shape {}
extension InsettableShape {
  func inset(by amount: CGFloat) -> InsetShape {
    InsetShape(shape:shape,amount:amount + ((self as? InsetShape)?.amount ?? 0))
  }
}
struct InsetShape: InsettableShape {
  let shape: String
  let amount: CGFloat
}
extension Circle: InsettableShape {}
extension Rectangle: InsettableShape {}
extension RoundedRectangle: InsettableShape {}
extension Capsule: InsettableShape {}
extension Ellipse: InsettableShape {}
// Container and background modifiers outside a view builder take effect
// when traversing the view, after the builder has created the shapes.
private struct InheritedBackground: Primitive {
  let shape: String
  func emit(_ parent: UInt32, _ key: UInt64) {
    environmentValues.backgroundPaint.paint(shape).emit(parent,key)
  }
}
struct ContainerRelativeShape: InsettableShape {
  let shape = "relative"
}
struct ScaledShape<S: Shape>: Shape {
  let base: S
  let scale: CGFloat
  var shape: String { base.shape }
}
extension Shape {
  func scale(_ value: CGFloat) -> ScaledShape<Self> { ScaledShape(base:self, scale:value) }
  func fill(_ gradient: LinearGradient) -> PocketElement { gradientFill(gradient) }
}
struct GroupBox:View {
  private let contents:Group
  private let label:Group?
  init<L:View>(label:L,@ViewBuilder content:()->Group){
    self.init(content:content,label:{label})
  }
  init(@ViewBuilder content:()->Group){
    contents=content()
    label=nil
  }
  init(@ViewBuilder content:()->Group,@ViewBuilder label:()->Group){
    contents=content()
    self.label=label()
  }
  init(_ title:String,@ViewBuilder content:()->Group){
    self.init(content:content,label:{Text(title)})
  }
  var body:some View {
    VStack(alignment:.leading,spacing:8){
      if let label {label.font(.headline)}
      contents
    }
    .frame(maxWidth:.infinity,alignment:.leading)
    .padding(16)
    .background(in:RoundedRectangle(cornerRadius:12))
  }
}
private struct BackgroundShadow: ShapeStyle {
  var base: AnyShapeStyle?
  let value: ShadowStyle
  func paint(_ shape:String) -> PocketElement {
    (base ?? environmentValues.backgroundPaint).paint(shape).shadow(value)
  }
}
extension Material {
  func shadow(_ style:ShadowStyle)->AnyShapeStyle {
    AnyShapeStyle(BackgroundShadow(base:AnyShapeStyle(self),value:style))
  }
}
extension Color {
  func shadow(_ style: ShadowStyle) -> AnyShapeStyle {
    AnyShapeStyle(BackgroundShadow(base:AnyShapeStyle(self),value:style),baseColor:self)
  }
}
extension ShapeStyle where Self == AnyShapeStyle {
  static func shadow(_ style:ShadowStyle) -> Self { AnyShapeStyle(BackgroundShadow(value:style)) }
}
extension ShapeStyle where Self == Color {
  static var indigo:Color { .indigo }
  static var teal:Color { .teal }
}
extension CGRect {
  func offsetBy(dx: CGFloat,dy: CGFloat) -> CGRect {
    CGRect(x:origin.x+dx,y:origin.y+dy,width:width,height:height)
  }
  func insetBy(dx: CGFloat,dy: CGFloat) -> CGRect {
    CGRect(x:minX+dx,y:minY+dy,width:width-2*dx,height:height-2*dy)
  }
}

enum SystemMenuStyle:String {case automatic,button,borderlessButton}
func ButtonMenuStyle()->SystemMenuStyle{.button}
func BorderlessButtonMenuStyle()->SystemMenuStyle{.borderlessButton}
struct MenuStyleConfiguration {let menu:Menu}
@MainActor @preconcurrency protocol MenuStyle {
  associatedtype Body:View
  typealias Configuration=MenuStyleConfiguration
  @ViewBuilder func makeBody(configuration:Configuration)->Body
}
typealias MenuRenderer=(MenuStyleConfiguration)->any View
var menuRenderer:MenuRenderer?
private struct MenuScope:Primitive {
  let content:any View
  let renderer:MenuRenderer
  func emit(_ parent:UInt32,_ key:UInt64){
    let previous=menuRenderer
    menuRenderer=renderer
    defer{menuRenderer=previous}
    content.emit(parent,path(key,0x1610))
  }
}
extension View {
  func menuStyle(_ style:SystemMenuStyle) -> PocketElement { PocketElement(.effect,"menuStyle "+style.rawValue,self) }
  func menuStyle<S:MenuStyle>(_ style:S)->some View{
    MenuScope(content:self,renderer:{style.makeBody(configuration:$0)})
  }
  func menuIndicator(_ visibility:Visibility) -> PocketElement { PocketElement(.effect,"menuIndicator \(visibility)",self) }
}

enum ContentMarginPlacement {case automatic,scrollContent,scrollIndicators}
enum HoverEffect:String {case automatic,highlight,lift}
extension View {
  func hoverEffect(_ effect:HoverEffect = .automatic,isEnabled:Bool=true)->PocketElement {
    PocketElement(.effect,"hover "+(isEnabled ? effect.rawValue:"none"),self)
  }
  func contentMargins(_ length:CGFloat,for placement:ContentMarginPlacement = .automatic)->PocketElement{
    contentMargins(.all,length,for:placement)
  }
  func contentMargins(_ edges:Edge.Set,_ length:CGFloat?,for placement:ContentMarginPlacement = .automatic)->PocketElement {
    padding(edges,placement == .scrollIndicators ? 0 : length ?? 0)
  }
  func overlay<S:ShapeStyle,T:Shape>(_ style:S,in shape:T)->PocketElement {
    overlay { shape.fill(style) }
  }
  func overlay<S:ShapeStyle>(_ style:S,in stroke:OutlinedShape)->PocketElement {
    let ink=(style as? Color) ?? .secondary
    return overlay { PocketElement(.shape,stroke.form+" "+ink.rawValue+" "+String(stroke.width)) }
  }
}
struct OutlinedShape {
  let form:String
  let width:CGFloat
  static var capsule:Capsule{Capsule()}
  static var circle:Circle{Circle()}
  static var rect:Rectangle{Rectangle()}
}
extension Shape {
  @_disfavoredOverload func stroke(lineWidth:CGFloat=1)->OutlinedShape{OutlinedShape(form:shape,width:lineWidth)}
}
