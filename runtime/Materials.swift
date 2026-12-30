struct BlendedGradient:ShapeStyle,Primitive {
  let gradient:LinearGradient
  let mode:BlendMode
  var alpha:Double=1
  func opacity(_ value:Double)->Self{var copy=self;copy.alpha*=value;return copy}
  func paint(_ shape:String)->PocketElement{gradient.paint(shape).blendMode(mode).opacity(alpha)}
  func emit(_ parent:UInt32,_ key:UInt64){paint("rect").emit(parent,key)}
}
extension LinearGradient {
  func blendMode(_ mode:BlendMode)->BlendedGradient{BlendedGradient(gradient:self,mode:mode)}
}
struct AnyShapeStyle: ShapeStyle,Primitive {
  let make:(String)->PocketElement
  let baseColor:Color?
  let linear:LinearGradient?
  init<S:ShapeStyle>(_ style:S, baseColor:Color?=nil){
    make=style.paint
    self.baseColor=baseColor ?? (style as? Color)
    linear=(style as? LinearGradient) ?? (style as? Gradient)?.linear
  }
  private init(_ base:Self,mode:BlendMode) {
    baseColor=base.baseColor
    linear=base.linear
    make={ base.paint($0).blendMode(mode) }
  }
  func blendMode(_ mode:BlendMode) -> Self { Self(self,mode:mode) }
  func paint(_ shape:String)->PocketElement{make(shape)}
  func emit(_ parent:UInt32,_ key:UInt64){paint("rect").emit(parent,key)}
}
struct ShadowStyle {
  let color: Color
  let radius,x,y:CGFloat
  static func drop(color:Color = .black.opacity(0.33),radius:CGFloat,x:CGFloat=0,y:CGFloat=0)->Self{
    Self(color:color,radius:radius,x:x,y:y)
  }
}
protocol ShapeGradient:ShapeStyle,Primitive {
  var fields:String { get }
}
extension LinearGradient:ShapeGradient {
  var fields:String{"pathGradient "+value}
}
struct MeshGradient:ShapeGradient {
  let width,height:Int
  let points:[SIMD2<Float>]
  let colors:[Color]
  let background:Color
  let smoothsColors:Bool
  init(width:Int,height:Int,points:[SIMD2<Float>],colors:[Color],background:Color = .clear,smoothsColors:Bool = true){
    self.width=width
    self.height=height
    self.points=points
    self.colors=colors
    self.background=background
    self.smoothsColors=smoothsColors
  }
  var fields:String {
    var result="meshGradient \(width) \(height) \(background.rawValue) \(smoothsColors ? 1:0)"
    guard (2...64).contains(width),(2...64).contains(height),
          points.count==width*height, colors.count==points.count else{return result}
    for i in points.indices {
      let p=points[i]
      result+=" \(p.x) \(p.y) \(colors[i].rawValue)"
    }
    return result
  }
  func paint(_ shape:String)->PocketElement{PocketElement(.effect,fields,PocketElement(.shape,"\(shape) currentColor 0"))}
  func emit(_ parent:UInt32,_ key:UInt64){paint("rect").emit(parent,key)}
}
struct AngularGradient:ShapeGradient{
  let gradient:Gradient
  let center:UnitPoint
  let angle:Angle
  init(gradient:Gradient,center:UnitPoint,angle:Angle = .zero){
    self.gradient=gradient
    self.center=center
    self.angle=angle
  }
  init(colors:[Color],center:UnitPoint,angle:Angle = .zero){
    self.init(gradient:Gradient(colors:colors),center:center,angle:angle)
  }
  init(stops:[Gradient.Stop],center:UnitPoint,angle:Angle = .zero){
    self.init(gradient:Gradient(stops:stops),center:center,angle:angle)
  }
  init(gradient:Gradient,center:UnitPoint,startAngle:Angle,endAngle:Angle){
    let span=(endAngle-startAngle).radians/(2*Double.pi)
    let stops=gradient.stops.map {Gradient.Stop(color:$0.color,location:$0.location*abs(span))}
    if span<0 {
      self.init(gradient:Gradient(stops:stops.reversed().map{Gradient.Stop(color:$0.color,location:1-$0.location)}),center:center,angle:startAngle)
    }else{
      self.init(gradient:Gradient(stops:stops),center:center,angle:startAngle)
    }
  }
  init(colors:[Color],center:UnitPoint,startAngle:Angle,endAngle:Angle){
    self.init(gradient:Gradient(colors:colors),center:center,startAngle:startAngle,endAngle:endAngle)
  }
  var fields:String{"angularGradient \(center.x) \(center.y) \(angle.radians) "+gradient.fields}
  func paint(_ shape:String)->PocketElement{PocketElement(.effect,fields,PocketElement(.shape,"\(shape) currentColor 0"))}
  func emit(_ parent:UInt32,_ key:UInt64){paint("rect").emit(parent,key)}
}
struct RadialGradient:ShapeGradient {
  let gradient:Gradient
  let center:UnitPoint
  let startRadius,endRadius:CGFloat
  init(gradient:Gradient,center:UnitPoint,startRadius:CGFloat,endRadius:CGFloat){
    self.gradient=gradient
    self.center=center
    self.startRadius=startRadius
    self.endRadius=endRadius
  }
  init(colors:[Color],center:UnitPoint,startRadius:CGFloat,endRadius:CGFloat){
    self.init(gradient:Gradient(colors:colors),center:center,startRadius:startRadius,endRadius:endRadius)
  }
  init(stops:[Gradient.Stop],center:UnitPoint,startRadius:CGFloat,endRadius:CGFloat){
    self.init(gradient:Gradient(stops:stops),center:center,startRadius:startRadius,endRadius:endRadius)
  }
  var fields:String{"radialGradient \(center.x) \(center.y) \(startRadius) \(endRadius) "+gradient.fields}
  func paint(_ shape:String)->PocketElement{PocketElement(.effect,fields,PocketElement(.shape,"\(shape) currentColor 0"))}
  func emit(_ parent:UInt32,_ key:UInt64){paint("rect").emit(parent,key)}
}
extension ShapeStyle where Self == Color {
  static var background:Color{Color(UIColor.systemBackground)}
}
enum SymbolRenderingMode:String {case monochrome,hierarchical,palette,multicolor}
extension View {
  func symbolRenderingMode(_ mode:SymbolRenderingMode?)->PocketElement{
    PocketElement(.effect,"symbolRendering "+(mode?.rawValue ?? "automatic"),self)
  }
}
enum Material: String, ShapeStyle {
  case ultraThin, thin, regular, thick, ultraThick
  static let bar: Self = .regular
  func paint(_ shape: String) -> PocketElement {
    PocketElement(.clipShape, shape, PocketElement(.effect, "material " + rawValue, Color.clear))
  }
}
extension ShapeStyle where Self == Material {
  static var ultraThinMaterial: Material { .ultraThin }
  static var thinMaterial: Material { .thin }
  static var regularMaterial: Material { .regular }
  static var thickMaterial: Material { .thick }
  static var ultraThickMaterial: Material { .ultraThick }
}
struct GlassEffectContainer: View {
  let spacing: CGFloat?
  let content: Group
  init(spacing: CGFloat? = nil, @ViewBuilder content: () -> Group) {
    self.spacing = spacing
    self.content = content()
  }
  @_disfavoredOverload init<Content:View>(spacing:CGFloat?=nil,content:()->Content){
    self.spacing=spacing
    self.content=Group([content()])
  }
  var body: some View { PocketElement(.effect, "glassContainer \(spacing ?? 0)", content) }
}

enum SymbolEffect: String { case bounce, pulse, scale }
struct SymbolEffectOptions {
  let repeats: Bool
  static let repeating = Self(repeats: true)
  static let nonRepeating = Self(repeats: false)
}
extension PocketElement {
  // Shape.fill returns a painted element. Keep the original outline when
  // the caller chains a second, inset stroke over a solid or material fill.
  func strokeBorder(_ color: Color, lineWidth: CGFloat = 1) -> PocketElement {
    guard lineWidth > 0 else { return self }
    let contour: String
    switch kind {
    case .shape: contour = String(value.prefix { $0 != " " })
    case .clipShape: contour = value
    default:
      if let base = children as? PocketElement {
        var copy = self
        copy.children = base.strokeBorder(color, lineWidth: lineWidth)
        return copy
      }
      contour = "rect"
    }
    return overlay { PocketElement(.shape, "\(contour) \(color.rawValue) \(lineWidth)") }
  }
}
extension View {
  func foregroundStyle<S: ShapeStyle, T: ShapeStyle>(_ primary: S, _ secondary: T) -> PocketElement {
    let ink = (secondary as? Color)?.rawValue ?? "material"
    return PocketElement(.effect, "secondaryInk " + ink, foregroundStyle(primary))
  }
  func containerRelativeFrame(_ axes: Axis.Set, alignment: Alignment = .center) -> PocketElement {
    PocketElement(.effect, "containerFrame \(axes.rawValue) \(alignment.rawValue)", self)
  }
  func symbolEffect(_ effect: SymbolEffect, options: SymbolEffectOptions = .repeating, isActive: Bool = true) -> PocketElement {
    let mode = !isActive || environmentValues.accessibilityReduceMotion ? "off" : options.repeats ? "repeat" : "once"
    return PocketElement(.effect, "symbolAnimation \(effect.rawValue) \(mode)", self)
  }
  func blur(radius:CGFloat,opaque:Bool=false)->PocketElement{
    PocketElement(.effect,"blur \(max(0,radius))",self)
  }
  func overlay(_ color:Color,alignment:Alignment = .center)->PocketElement{
    overlay(alignment:alignment){color}
  }
  func background(_ material:Material)->PocketElement{background(material.paint("rect"))}
  func foregroundStyle<S:ShapeStyle>(_ style:S)->PocketElement{
    if let color=style as? Color{return foregroundStyle(color)}
    if let material=style as? Material, let contour=self as? any Shape {
      return contour.fill(material)
    }
    if let blended=style as? BlendedGradient{
      return foregroundStyle(blended.gradient).blendMode(blended.mode).opacity(blended.alpha)
    }
    if let gradient=style as? LinearGradient{
      return PocketElement(.effect,"inkGradient "+gradient.value,self)
    }
    return foregroundStyle(.primary)
  }
  func shadow(_ style:ShadowStyle)->PocketElement{
    shadow(color:style.color,radius:style.radius,x:style.x,y:style.y)
  }
  func zIndex(_ value: Double) -> PocketElement {
    PocketElement(.effect, "zIndex \(value)", self)
  }
  func symbolVariant(_ variant: SymbolVariants) -> PocketElement {
    PocketElement(.effect, "symbolVariant " + variant.suffix, self)
  }
  func symbolEffect<Value: Hashable>(_ effect: SymbolEffect, value: Value) -> PocketElement {
    PocketElement(.effect, "symbolEffect \(effect.rawValue) \(stableHash(value))", self)
  }
  func scrollIndicators(_ visibility: Visibility, axes: Axis.Set = [.horizontal, .vertical]) -> PocketElement {
    PocketElement(.effect,"scrollIndicators \(visibility) \(axes.rawValue)",self)
  }
  func scrollContentBackground(_ visibility: Visibility) -> PocketElement {
    PocketElement(.effect,"scrollBackground \(visibility)",self)
  }
  func presentationDragIndicator(_ visibility: Visibility) -> PocketElement {
    PocketElement(.effect,"dragIndicator \(visibility)",self)
  }
  func fixedSize(horizontal: Bool = true, vertical: Bool = true) -> PocketElement {
    PocketElement(.effect,"fixedSize \((horizontal ? 1 : 0) + (vertical ? 2 : 0))",self)
  }
  func frame(minWidth: CGFloat, alignment: Alignment = .center) -> PocketElement {
    PocketElement(.minimum,"0 \(minWidth) \(alignment.rawValue)",self)
  }
}

enum CGLineCap: String { case butt, round, square }
struct TrimmedShape:Primitive {
  let makePath:(CGRect)->Path
  let shape: String
  let start: CGFloat
  let end: CGFloat
  fileprivate var rotationAngle: Angle = .zero
  fileprivate var pivot: UnitPoint = .center
  func rotation(_ angle: Angle, anchor: UnitPoint = .center) -> Self {
    var copy = self
    copy.rotationAngle = copy.rotationAngle + angle
    copy.pivot = anchor
    return copy
  }
  private func rotated(_ element: PocketElement) -> PocketElement {
    rotationAngle == .zero ? element : element.rotationEffect(rotationAngle, anchor: pivot)
  }
  func path(in rect:CGRect)->Path {
    let p=makePath(rect).trimmedPath(from:start,to:end)
    if rotationAngle == .zero {return p}
    let x=rect.minX+pivot.x*rect.width,y=rect.minY+pivot.y*rect.height
    return p.applying(CGAffineTransform(translationX:x,y:y).rotated(by:rotationAngle.radians).translatedBy(x:-x,y:-y))
  }
  func transform(_ transform:CGAffineTransform)->PathShape {
    PathShape{self.path(in:$0).applying(transform)}
  }
  func emit(_ parent:UInt32,_ key:UInt64){transform(.identity).emit(parent,key)}
  fileprivate func strokePath(_ color: Color,style:StrokeStyle,gradient:String?=nil)->PocketElement {
    guard end>start,style.lineWidth>0 else{return Color.clear.paint(shape)}
    if shape=="path" || ((start>0 || end<1) && shape != "ellipse" && shape != "circle") {
      return PocketElement(.effect,"shapePath",GeometryReader{ proxy in
        let path=self.path(in:CGRect(origin:.zero,size:proxy.size))
        let drawing=path.stroke(color,style:style)
        if let gradient {PocketElement(.effect,gradient,drawing)}else{drawing}
      })
    }
    let dash=style.dash.map{String($0)}.joined(separator:",")
    let body=PocketElement(.shape,"\(shape) \(color.rawValue) \(style.lineWidth) \(style.dashPhase) \(dash) \(start) \(end) \(style.lineCap.rawValue)")
    return rotated(gradient.map{PocketElement(.effect,$0,body)} ?? body)
  }
  func stroke(_ gradient:LinearGradient,style:StrokeStyle)->PocketElement{
    strokePath(.white,style:style,gradient:gradient.fields)
  }
  func stroke(_ gradient:LinearGradient,lineWidth:CGFloat=1)->PocketElement{
    stroke(gradient,style:StrokeStyle(lineWidth:lineWidth))
  }
  func stroke(_ gradient:AngularGradient,style:StrokeStyle)->PocketElement{
    strokePath(.white,style:style,gradient:gradient.fields)
  }
  func stroke(_ gradient:RadialGradient,style:StrokeStyle)->PocketElement{
    strokePath(.white,style:style,gradient:gradient.fields)
  }
  func stroke(_ gradient:RadialGradient,lineWidth:CGFloat=1)->PocketElement{
    stroke(gradient,style:StrokeStyle(lineWidth:lineWidth))
  }
  func stroke(_ gradient:AngularGradient,lineWidth:CGFloat=1)->PocketElement{
    stroke(gradient,style:StrokeStyle(lineWidth:lineWidth))
  }
  func stroke(_ color: Color = .primary, style: StrokeStyle) -> PocketElement {
    strokePath(color,style:style)
  }
  func stroke(_ color: Color = .primary, lineWidth: CGFloat = 1) -> PocketElement {
    stroke(color, style: StrokeStyle(lineWidth:lineWidth))
  }
}
extension Shape {
  func stroke(_ gradient: LinearGradient, style:StrokeStyle) -> PocketElement {
    trim().stroke(gradient,style:style)
  }
  func stroke(_ gradient: LinearGradient, lineWidth:CGFloat=1) -> PocketElement {
    trim().stroke(gradient,lineWidth:lineWidth)
  }
  func trim(from start: CGFloat = 0, to end: CGFloat = 1) -> TrimmedShape {
    TrimmedShape(makePath:path(in:), shape:shape, start: min(1,max(0,start)), end: min(1,max(0,end)))
  }
  func stroke(_ color:Color,style:StrokeStyle)->PocketElement {trim().stroke(color,style:style)}
  func stroke(style:StrokeStyle)->StrokedShape {StrokedShape(base:trim(),style:style)}
  func stroke(_ gradient:AngularGradient,style:StrokeStyle)->PocketElement {trim().stroke(gradient,style:style)}
  func stroke(_ gradient:AngularGradient,lineWidth:CGFloat=1)->PocketElement {trim().stroke(gradient,lineWidth:lineWidth)}
  func stroke(_ gradient:RadialGradient,style:StrokeStyle)->PocketElement {trim().stroke(gradient,style:style)}
  func stroke(_ gradient:RadialGradient,lineWidth:CGFloat=1)->PocketElement {trim().stroke(gradient,lineWidth:lineWidth)}
  func transform(_ transform:CGAffineTransform)->PathShape {
    PathShape{self.path(in:$0).applying(transform)}
  }
  func rotation(_ angle:Angle,anchor:UnitPoint = .center)->PathShape {
    trim().rotation(angle,anchor:anchor).transform(.identity)
  }
  func gradientFill(_ gradient:any ShapeGradient)->PocketElement {
    if shape != "path" {return gradient.paint(shape)}
    return PocketElement(.effect,"shapePath",GeometryReader{ proxy in
      PocketElement(.effect,gradient.fields,self.path(in:CGRect(origin:.zero,size:proxy.size)).fill(.white))
    })
  }
  func fill(_ gradient:AngularGradient)->PocketElement {gradientFill(gradient)}
  func fill(_ gradient:RadialGradient)->PocketElement {gradientFill(gradient)}
}
struct PathShape:Shape {
  let make:(CGRect)->Path
  var shape:String{"path"}
  func path(in rect:CGRect)->Path{make(rect)}
}
struct StrokedShape:Primitive {
  let base:TrimmedShape
  let style:StrokeStyle
  func fill(_ color:Color)->PocketElement{base.stroke(color,style:style)}
  func fill(_ gradient:any ShapeGradient)->PocketElement{base.strokePath(.white,style:style,gradient:gradient.fields)}
  func emit(_ parent:UInt32,_ key:UInt64){fill(.primary).emit(parent,key)}
}

extension Gradient:ShapeStyle {
  var linear:LinearGradient { LinearGradient(gradient:self,startPoint:.leading,endPoint:.trailing) }
  func paint(_ shape:String)->PocketElement{linear.paint(shape)}
}
extension ShapeStyle where Self==LinearGradient {
  static func linearGradient(colors:[Color],startPoint:UnitPoint,endPoint:UnitPoint)->LinearGradient {
    .init(colors:colors,startPoint:startPoint,endPoint:endPoint)
  }
  static func linearGradient(_ gradient:Gradient,startPoint:UnitPoint,endPoint:UnitPoint)->LinearGradient {
    .init(gradient:gradient,startPoint:startPoint,endPoint:endPoint)
  }
}
extension Color {
  var secondary: Color {
    rawValue == Color.background.rawValue ? Color(UIColor.secondarySystemBackground) : opacity(0.65)
  }
  var tertiary: Color {
    rawValue == Color(UIColor.systemFill).rawValue ? Color(UIColor.tertiarySystemFill) : opacity(0.3)
  }
}
extension ShapeStyle where Self==Color {
  static var fill: Color {Color(UIColor.systemFill)}
  static var separator:Color { Color.separator }
  static var cyan: Color {Color.cyan}
}
extension ShapeStyle where Self == Material {
  static var bar:Material { .bar }
}
extension Shape where Self==ContainerRelativeShape {
  static var containerRelative:Self{Self()}
}
extension View {
  func scenePadding(_ edges:Edge.Set = .all)->PocketElement {
    padding(edges, environmentValues.horizontalSizeClass == .regular ? 20 : 16)
  }
  func tint(_ style:AnyShapeStyle)->PocketElement{
    tint(style.baseColor ?? style.linear?.colors.first ?? .accentColor)
  }
}

extension LinearGradient {
  func opacity(_ value:Double)->LinearGradient {
    let updated=gradient.stops.map{Gradient.Stop(color:$0.color.opacity(value),location:$0.location)}
    return LinearGradient(gradient:Gradient(stops:updated),startPoint:startPoint,endPoint:endPoint)
  }
}

typealias AnyGradient=LinearGradient
