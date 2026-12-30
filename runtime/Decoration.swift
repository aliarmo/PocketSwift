// Only the base view participates in sizing. The foreground or background
// receives that final proposal, even when it contains a GeometryReader.
protocol ShapeStyle {
  associatedtype Resolved:ShapeStyle = Self
  func resolve(in environment:EnvironmentValues) -> Resolved
  func paint(_ shape: String) -> PocketElement
}
extension ShapeStyle where Resolved == Self {
  func resolve(in environment:EnvironmentValues) -> Self { self }
}
extension ShapeStyle {
  func paint(_ shape:String) -> PocketElement {
    guard Resolved.self != Self.self else {return Color.clear.paint(shape)}
    return resolve(in:environmentValues).paint(shape)
  }
}
extension Color: ShapeStyle {
  func paint(_ shape: String) -> PocketElement { PocketElement(.shape, "\(shape) \(rawValue) 0") }
}
struct ForegroundStyle: ShapeStyle {
  func paint(_ shape: String) -> PocketElement { PocketElement(.shape, "\(shape) currentColor 0") }
}
extension ShapeStyle where Self == ForegroundStyle {
  static var foreground: Self { Self() }
}
extension LinearGradient: ShapeStyle {
  func paint(_ shape: String) -> PocketElement {
    PocketElement(.clipShape, shape, PocketElement(.gradient, value, Color.clear))
  }
}
extension ShapeStyle where Self == Color {
  static var clear: Color { .clear }
  static var blue: Color { Color.blue }
  static var red: Color { Color.red }
  static var green: Color { Color.green }
  static var pink: Color { Color.pink }
  static var orange: Color { Color.orange }
  static var yellow: Color { Color.yellow }
  static var mint: Color { Color.mint }
  static var purple: Color { Color.purple }
  static var white: Color { Color.white }
  static var black: Color { Color.black }
  static var gray: Color { Color.gray }
  static var primary: Color { Color.primary }
  static var secondary: Color { Color.secondary }
  static var tertiary: Color { Color.tertiary }
  static var quaternary: Color { Color.quaternary }
}
// A mask made of overlapping filled shapes can be represented directly.
// Never walk a user's computed body again just to inspect its appearance.
private func maskLayers(_ view:(any View)?,color:String="#ffffffff",x:Double=0,y:Double=0,
                        depth:Int=0,layers:inout [String])->Bool{
  guard let view,depth<32,layers.count<48 else{return false}
  func append(_ value:String,_ fill:String)->Bool{
    guard value != "path",fill.hasPrefix("#") else{return false}
    layers.append("\(value) \(fill) \(x) \(y)")
    return true
  }
  if let group=view as? Group{
    for child in group.children{
      if !maskLayers(child,color:color,x:x,y:y,depth:depth+1,layers:&layers){return false}
    }
    return true
  }
  if let shape=view as? any Shape{return append(shape.shape,color)}
  guard let node=view as? PocketElement else{return false}
  switch node.kind{
  case .color:return maskLayers(node.children,color:node.value,x:x,y:y,depth:depth+1,layers:&layers)
  case .z,.effect:
    guard node.kind == .z || node.value=="isolate" else{return false}
    return maskLayers(node.children,color:color,x:x,y:y,depth:depth+1,layers:&layers)
  case .offset:
    let shift=node.value.split(separator:" ").compactMap{Double($0)}
    guard shift.count==2 else{return false}
    return maskLayers(node.children,color:color,x:x+shift[0],y:y+shift[1],depth:depth+1,layers:&layers)
  case .shape:
    let values=node.value.split(separator:" ")
    guard values.count==3,Double(values[2])==0 else{return false}
    return append(String(values[0]),values[1]=="currentColor" ? color:String(values[1]))
  default:return false
  }
}
// Inspect only known, non-computing wrappers. The mask never receives a
// second interactive subtree and cannot take part in hit testing.
private func maskOutline(_ view:(any View)?,_ alignment:Alignment,depth:Int=0)->((CGRect)->Path)?{
  guard depth<24,let view else{return nil}
  if let shape=view as? any Shape{return shape.path(in:)}
  if let path=view as? Path{return {_ in path}}
  if let painted=view as? PaintedOutline,painted.width==0{return painted.outline}
  if let group=view as? Group,group.children.count==1{
    return maskOutline(group.children.first,alignment,depth:depth+1)
  }
  guard let node=view as? PocketElement else{return nil}
  switch node.kind{
  case .effect where ["fit","fill","shapePath","isolate"].contains(node.value):
    return maskOutline(node.children,alignment,depth:depth+1)
  case .frame:
    let values=node.value.split(separator:" ")
    guard values.count>=3,let axes=Int(values[0]),let width=Double(values[1]),let height=Double(values[2]),
          let child=maskOutline(node.children,values.count>=4 ? Alignment(rawValue:String(values[3])) ?? .center:.center,depth:depth+1) else{return nil}
    return {bounds in
      let w=axes&1==1 ? max(0,width):bounds.width
      let h=axes&2==2 ? max(0,height):bounds.height
      let side=alignment.rawValue.lowercased()
      let ltr=environmentValues.layoutDirection != .rightToLeft
      let x=side.contains("leading") ? (ltr ? 0.0:1.0):side.contains("trailing") ? (ltr ? 1.0:0.0):0.5
      let y=side.contains("top") ? 0.0:side.contains("bottom") ? 1.0:0.5
      return child(CGRect(x:bounds.minX+x*(bounds.width-w),y:bounds.minY+y*(bounds.height-h),width:w,height:h))
    }
  case .offset:
    let shift=node.value.split(separator:" ").compactMap{Double($0)}
    guard shift.count==2,let child=maskOutline(node.children,alignment,depth:depth+1) else{return nil}
    return {child($0.offsetBy(dx:shift[0],dy:shift[1]))}
  default:return nil
  }
}
struct OffsetShape<Base:Shape>:Shape{
  let base:Base
  let offset:CGSize
  var shape:String{"path"}
  func path(in rect:CGRect)->Path{
    base.path(in:CGRect(x:rect.origin.x+offset.width,y:rect.origin.y+offset.height,
                        width:rect.width,height:rect.height))
  }
  func fill(_ color:Color)->PocketElement{base.fill(color).offset(offset)}
  func emit(_ parent:UInt32,_ key:UInt64){PocketElement(.offset,"\(offset.width) \(offset.height)",base).emit(parent,key)}
}
extension Shape {
  func offset(_ size:CGSize)->OffsetShape<Self>{OffsetShape(base:self,offset:size)}
  func offset(x:CGFloat=0,y:CGFloat=0)->OffsetShape<Self>{offset(CGSize(width:x,height:y))}
  func fill<S: ShapeStyle>(_ style: S) -> PocketElement { insetPaint(style.paint(shape)) }
  func insetPaint(_ paint: PocketElement) -> PocketElement {
    guard let inset = self as? InsetShape else { return paint }
    return paint.padding(inset.amount)
  }
}
extension Shape where Self == RoundedRectangle {
  static func rect(cornerRadius: CGFloat, style: RoundedCornerStyle = .continuous) -> Self {
    Self(cornerRadius: cornerRadius, style: style)
  }
}
extension Shape where Self == Circle { static var circle: Circle { Circle() } }
extension Shape where Self == Rectangle { static var rect: Rectangle { Rectangle() } }
extension Shape where Self == Capsule { static var capsule: Capsule { Capsule() } }
extension View {
  private func decorated(_ layer: String, _ alignment: Alignment, _ view: any View) -> PocketElement {
    // Siblings in an overlay share their base's proposal.
    let content:any View
    if let group=view as? Group,group.children.count>1 {
      content=ZStack(alignment:alignment){group}
    } else {content=view}
    return PocketElement(
      .decorated, "", Group([self, PocketElement(.decoration, layer + " " + alignment.rawValue, content)]))
  }
  func overlay(alignment: Alignment = .center, @ViewBuilder content: () -> Group) -> PocketElement {
    decorated("above", alignment, content())
  }
  func overlay<V: View>(_ view: V, alignment: Alignment = .center) -> PocketElement {
    decorated("above", alignment, view)
  }
  func background(alignment: Alignment = .center, @ViewBuilder content: () -> Group) -> PocketElement {
    decorated("below", alignment, content())
  }
  func background<V: View>(_ view: V, alignment: Alignment = .center) -> PocketElement {
    decorated("below", alignment, view)
  }
  func background<S:ShapeStyle>(_ style:S,ignoresSafeAreaEdges edges:Edge.Set)->PocketElement {
    decorated("below",.center,Rectangle().fill(style).ignoresSafeArea(edges:edges))
  }
  func background<S: ShapeStyle, T: Shape>(_ style: S, in shape: T) -> PocketElement {
    background(shape.fill(style))
  }
  func clipShape<S: Shape>(_ shape: S,style:FillStyle=FillStyle()) -> PocketElement {
    let value=shape.shape
    if value=="path"{
      return PocketElement(.clipShape,"path",MeasuredClip(content:self,outline:shape.path(in:),evenOdd:style.isEOFilled))
    }
    return PocketElement(.clipShape,value,self)
  }
  func clipShape(_ path:Path,style:FillStyle=FillStyle())->PocketElement{
    PocketElement(.clipShape,"path",MeasuredClip(content:self,outline:{_ in path},evenOdd:style.isEOFilled))
  }
  func mask<V: View>(_ mask: V) -> PocketElement { previewMask(mask) }
  func mask(alignment: Alignment = .center, @ViewBuilder _ mask: () -> Group) -> PocketElement {
    previewMask(mask(),alignment)
  }
  private func previewMask(_ mask:any View,_ alignment:Alignment = .center) -> PocketElement {
    // Shapes use the clip path and gradients preserve the alpha of each
    // stop. Avoid mounting arbitrary custom bodies twice for a shimmer
    // effect. For those masks we can only clip to the proposed bounds.
    if let wrapper = mask as? ModifierContent { return previewMask(wrapper.view,alignment) }
    if let group = mask as? Group, group.children.count == 1 {
      return previewMask(group.children[0],alignment)
    }
    if let gradient = mask as? LinearGradient {
      return PocketElement(.effect, "maskGradient " + gradient.value, self)
    }
    if let shape=mask as? any Shape{
      return clipShape(shape)
    }
    if let color = mask as? Color {
      return PocketElement(.effect, "maskGradient 0 " + color.rawValue, self)
    }
    if let element = mask as? PocketElement {
      if element.kind == .effect,element.value=="luminanceToAlpha" {
        var layers=[String]()
        if maskLayers(element.children,layers:&layers),!layers.isEmpty{
          return PocketElement(.effect,"maskLuma "+layers.joined(separator:" "),self)
        }
      }
      if element.kind == .clipShape { return PocketElement(.clipShape, element.value, self) }
      if element.kind == .shape {
        let parts = element.value.split(separator: " ")
        if parts.count >= 2 {
          let paint = PocketElement(.effect, "maskGradient 0 " + String(parts[1]), self)
          return PocketElement(.clipShape, String(parts[0]), paint)
        }
      }
    }
    if let outline=maskOutline(mask,alignment){
      return PocketElement(.clipShape,"path",MeasuredClip(content:self,outline:outline,evenOdd:false))
    }
    return clipped()
  }
  func border(_ color: Color, width: CGFloat = 1) -> PocketElement {
    PocketElement(.border, "\(width) \(color.rawValue)", self)
  }
  func border(_ color:Color,width:CGFloat=1,cornerRadius:CGFloat)->some View {
    border(color,width:width).cornerRadius(cornerRadius)
  }
  func border(_ style:AngularGradient,width:CGFloat=1)->some View{
    overlay{Rectangle().stroke(style,lineWidth:width*2).clipped().allowsHitTesting(false)}
  }
  func border(_ style:LinearGradient,width:CGFloat=1)->some View{
    overlay{Rectangle().stroke(style,lineWidth:width*2).clipped().allowsHitTesting(false)}
  }
  func border(_ style:RadialGradient,width:CGFloat=1)->some View{
    overlay{Rectangle().stroke(style,lineWidth:width*2).clipped().allowsHitTesting(false)}
  }
}
