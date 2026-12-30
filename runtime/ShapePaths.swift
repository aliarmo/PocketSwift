struct UIRectCorner:OptionSet {
  var rawValue:Int
  static let topLeft=Self(rawValue:1),topRight=Self(rawValue:2)
  static let bottomLeft=Self(rawValue:4),bottomRight=Self(rawValue:8)
  static let allCorners:Self=[.topLeft,.topRight,.bottomLeft,.bottomRight]
}
struct CGPath { let path:Path }
struct UIBezierPath {
  let cgPath:CGPath
  init(ovalIn rect:CGRect){
    var path=Path()
    path.addEllipse(in:rect)
    cgPath=CGPath(path:path)
  }
  init(roundedRect rect:CGRect,cornerRadius:CGFloat){
    self.init(roundedRect:rect,byRoundingCorners:.allCorners,cornerRadii:CGSize(width:cornerRadius,height:cornerRadius))
  }
  init(roundedRect r:CGRect,byRoundingCorners corners:UIRectCorner,cornerRadii size:CGSize){
    let x=max(0,min(size.width,r.width/2)), y=max(0,min(size.height,r.height/2))
    let l=r.minX,t=r.minY,b=r.maxY,h=r.maxX
    let tl=corners.contains(.topLeft),tr=corners.contains(.topRight)
    let bl=corners.contains(.bottomLeft),br=corners.contains(.bottomRight)
    var p=Path()
    p.move(to:.init(x:tl ? l+x:l,y:t))
    p.addLine(to:.init(x:tr ? h-x:h,y:t))
    if tr {p.addQuadCurve(to:.init(x:h,y:t+y),control:.init(x:h,y:t))}
    p.addLine(to:.init(x:h,y:br ? b-y:b))
    if br {p.addQuadCurve(to:.init(x:h-x,y:b),control:.init(x:h,y:b))}
    p.addLine(to:.init(x:bl ? l+x:l,y:b))
    if bl {p.addQuadCurve(to:.init(x:l,y:b-y),control:.init(x:l,y:b))}
    p.addLine(to:.init(x:l,y:tl ? t+y:t))
    if tl {p.addQuadCurve(to:.init(x:l+x,y:t),control:.init(x:l,y:t))}
    p.closeSubpath()
    p.roundedClip="corners:\(corners.rawValue):\(x):\(y)"
    cgPath=CGPath(path:p)
  }
}
extension Path {
  init(_ value:CGPath){self=value.path}
  init(roundedRect rect:CGRect,cornerRadius:CGFloat,style:RoundedCornerStyle = .circular){
    self.init(UIBezierPath(roundedRect:rect,cornerRadius:cornerRadius).cgPath)
  }
  init(roundedRect rect:CGRect,cornerRadii:RectangleCornerRadii,style:RoundedCornerStyle = .circular){
    self=UnevenRoundedRectangle(cornerRadii:cornerRadii,style:style).path(in:rect)
  }
  var cgPath:CGPath{CGPath(path:self)}
}

struct RectangleCornerRadii:Equatable {
  var topLeading:CGFloat=0,bottomLeading:CGFloat=0,bottomTrailing:CGFloat=0,topTrailing:CGFloat=0
}
extension GeometryProxy{
  func concentricCornerRadii(in rect:CGRect)->RectangleCornerRadii?{
    let token=environmentValues.relativeShape
    let r:[CGFloat]
    if let radius=Double(token){r=Array(repeating:radius,count:4)}
    else if token.hasPrefix("radii:"){r=token.split(separator:":").dropFirst().compactMap{Double($0)}}
    else if token=="capsule"{r=Array(repeating:min(size.width,size.height)/2,count:4)}
    else{return nil}
    guard r.count==4,rect.width>0,rect.height>0 else{return nil}
    let left=rect.minX,right=size.width-rect.maxX,top=rect.minY,bottom=size.height-rect.maxY
    func radius(_ value:CGFloat,_ x:CGFloat,_ y:CGFloat)->CGFloat{
      max(0,min(rect.width/2,rect.height/2,value-max(x,y)))
    }
    return .init(topLeading:radius(r[0],left,top),bottomLeading:radius(r[3],left,bottom),
                 bottomTrailing:radius(r[2],right,bottom),topTrailing:radius(r[1],right,top))
  }
}
struct UnevenRoundedRectangle:InsettableShape {
  let cornerRadii:RectangleCornerRadii
  init(cornerRadii:RectangleCornerRadii,style:RoundedCornerStyle = .continuous){self.cornerRadii=cornerRadii}
  init(topLeadingRadius:CGFloat=0,bottomLeadingRadius:CGFloat=0,bottomTrailingRadius:CGFloat=0,
       topTrailingRadius:CGFloat=0,style:RoundedCornerStyle = .continuous){
    self.init(cornerRadii:.init(topLeading:topLeadingRadius,bottomLeading:bottomLeadingRadius,
                               bottomTrailing:bottomTrailingRadius,topTrailing:topTrailingRadius),style:style)
  }
  private var radii:[CGFloat] {
    [cornerRadii.topLeading,cornerRadii.topTrailing,cornerRadii.bottomTrailing,cornerRadii.bottomLeading]
      .map{$0.isFinite ? max(0,$0):0}
  }
  var shape:String {"radii:"+radii.map{String($0)}.joined(separator:":")}
  func path(in rect:CGRect)->Path {
    let r=radii, w=max(r[0]+r[1],r[2]+r[3]), h=max(r[0]+r[3],r[1]+r[2])
    let scale=min(1,w>0 ? rect.width/w:1,h>0 ? rect.height/h:1)
    let a=r[0]*scale,b=r[1]*scale,c=r[2]*scale,d=r[3]*scale
    let x=rect.minX,y=rect.minY,right=rect.maxX,bottom=rect.maxY
    var p=Path()
    p.move(to:.init(x:x+a,y:y))
    p.addLine(to:.init(x:right-b,y:y))
    p.addQuadCurve(to:.init(x:right,y:y+b),control:.init(x:right,y:y))
    p.addLine(to:.init(x:right,y:bottom-c))
    p.addQuadCurve(to:.init(x:right-c,y:bottom),control:.init(x:right,y:bottom))
    p.addLine(to:.init(x:x+d,y:bottom))
    p.addQuadCurve(to:.init(x:x,y:bottom-d),control:.init(x:x,y:bottom))
    p.addLine(to:.init(x:x,y:y+a))
    p.addQuadCurve(to:.init(x:x+a,y:y),control:.init(x:x,y:y))
    p.closeSubpath()
    p.roundedClip=shape
    return p
  }
}
