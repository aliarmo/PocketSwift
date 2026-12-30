import WASILibc

protocol Animatable {
  associatedtype AnimatableData
  var animatableData: AnimatableData { get set }
}

extension CGPoint {
  func applying(_ t:CGAffineTransform)->Self {
    Self(x:t.a*x+t.c*y+t.tx, y:t.b*x+t.d*y+t.ty)
  }
  fileprivate func between(_ next:Self,_ t:CGFloat)->Self {
    Self(x:x+(next.x-x)*t,y:y+(next.y-y)*t)
  }
  fileprivate func distance(_ next:Self)->CGFloat {
    hypot(x-next.x,y-next.y)
  }
}

extension Path {
  enum Element:Equatable {
    case move(to:CGPoint), line(to:CGPoint)
    case quadCurve(to:CGPoint,control:CGPoint)
    case curve(to:CGPoint,control1:CGPoint,control2:CGPoint)
    case closeSubpath
  }
  var isEmpty:Bool { primitive == 0 && commands.isEmpty }

  // Keep rectangles and ellipses as single records while painting. Expand
  // them lazily only when callers inspect the path or change its geometry.
  func forEach(_ visit:(Element)->Void) {
    func box(_ code:UInt32,_ r:CGRect) {
      let l=r.minX,t=r.minY,b=r.maxY,h=r.maxX
      if code==1 {
        visit(.move(to:r.origin))
        visit(.line(to:.init(x:h,y:t)))
        visit(.line(to:.init(x:h,y:b)))
        visit(.line(to:.init(x:l,y:b)))
      } else {
        let x=r.midX,y=r.midY,dx=r.width*0.2761423749153967,dy=r.height*0.2761423749153967
        visit(.move(to:.init(x:h,y:y)))
        visit(.curve(to:.init(x:x,y:b),control1:.init(x:h,y:y+dy),control2:.init(x:x+dx,y:b)))
        visit(.curve(to:.init(x:l,y:y),control1:.init(x:x-dx,y:b),control2:.init(x:l,y:y+dy)))
        visit(.curve(to:.init(x:x,y:t),control1:.init(x:l,y:y-dy),control2:.init(x:x-dx,y:t)))
        visit(.curve(to:.init(x:h,y:y),control1:.init(x:x+dx,y:t),control2:.init(x:h,y:y-dy)))
      }
      visit(.closeSubpath)
    }
    if primitive != 0 { box(primitive,bounds); return }
    var i=0
    func take()->CGPoint {
      defer{i+=2}
      return CGPoint(x:Double(Float(bitPattern:commands[i])),y:Double(Float(bitPattern:commands[i+1])))
    }
    while i<commands.count {
      let code=commands[i]
      i+=1
      switch code {
      case 1,2:
        let origin=take(),size=take()
        box(code,CGRect(origin:origin,size:CGSize(width:size.x,height:size.y)))
      case 3: visit(.move(to:take()))
      case 4: visit(.line(to:take()))
      case 5:
        let control=take()
        visit(.quadCurve(to:take(),control:control))
      case 6:
        let a=take(),b=take()
        visit(.curve(to:take(),control1:a,control2:b))
      default: visit(.closeSubpath)
      }
    }
  }

  var currentPoint:CGPoint? {
    var start:CGPoint?,point:CGPoint?
    forEach {
      switch $0 {
      case .move(let to): start=to;point=to
      case .line(let to),.quadCurve(let to,_),.curve(let to,_,_): point=to
      case .closeSubpath: point=start
      }
    }
    return point
  }
  var boundingRect:CGRect {
    if primitive != 0 { return bounds }
    var x=Double.infinity,y=x,right = -x,bottom = -y
    func include(_ p:CGPoint) {
      x=min(x,p.x);y=min(y,p.y);right=max(right,p.x);bottom=max(bottom,p.y)
    }
    forEach {
      switch $0 {
      case .move(let p),.line(let p):include(p)
      case .quadCurve(let p,let a):include(a);include(p)
      case .curve(let p,let a,let b):include(a);include(b);include(p)
      case .closeSubpath:break
      }
    }
    return x.isFinite ? CGRect(x:x,y:y,width:right-x,height:bottom-y):.zero
  }
  mutating func addPath(_ path:Path,transform t:CGAffineTransform = .identity) {
    path.forEach {
      switch $0 {
      case .move(let p):move(to:p.applying(t))
      case .line(let p):addLine(to:p.applying(t))
      case .quadCurve(let p,let a):addQuadCurve(to:p.applying(t),control:a.applying(t))
      case .curve(let p,let a,let b):addCurve(to:p.applying(t),control1:a.applying(t),control2:b.applying(t))
      case .closeSubpath:closeSubpath()
      }
    }
  }
  func applying(_ t:CGAffineTransform)->Path {
    if t == .identity { return self }
    return Path{$0.addPath(self,transform:t)}
  }
  func offsetBy(dx:CGFloat,dy:CGFloat)->Path { applying(.init(translationX:dx,y:dy)) }

  mutating func addArc(center:CGPoint,radius:CGFloat,startAngle:Angle,endAngle:Angle,clockwise:Bool,transform:CGAffineTransform = .identity) {
    let turn=2*Double.pi
    let delta=endAngle.radians-startAngle.radians
    guard delta.isFinite else{return}
    var sweep=delta.truncatingRemainder(dividingBy:turn)
    if sweep==0 && delta != 0 {sweep=clockwise ? -turn:turn}
    if clockwise && sweep>0 {sweep-=turn}
    if !clockwise && sweep<0 {sweep+=turn}
    addRelativeArc(center:center,radius:radius,startAngle:startAngle,delta:.radians(sweep),transform:transform)
  }
  mutating func addRelativeArc(center:CGPoint,radius:CGFloat,startAngle:Angle,delta:Angle,transform:CGAffineTransform = .identity) {
    guard startAngle.radians.isFinite,delta.radians.isFinite,radius.isFinite,radius>=0 else{return}
    let sweep=max(-2*Double.pi,min(2*Double.pi,delta.radians))
    let count=max(1,Int(ceil(abs(sweep)/(.pi/2))))
    let step=sweep/Double(count),k=4/3.0*tan(step/4)
    func point(_ u:Double,_ v:Double,_ offset:Double=0)->CGPoint {
      CGPoint(x:center.x+radius*(u-offset*v),y:center.y+radius*(v+offset*u)).applying(transform)
    }
    var x=cos(startAngle.radians),y=sin(startAngle.radians)
    if isEmpty {move(to:point(x,y))}else{addLine(to:point(x,y))}
    guard radius>0,sweep != 0 else{return}
    for i in 1...count {
      let angle=startAngle.radians+Double(i)*step
      let u=cos(angle),v=sin(angle)
      addCurve(to:point(u,v),control1:point(x,y,k),control2:point(u,v,-k))
      x=u;y=v
    }
  }

  // Subdivide curves by their excess control polygon length. The relative
  // error criterion also works for unit-normalized chart coordinates.
  func trimmedPath(from start:CGFloat,to end:CGFloat)->Path {
    guard end>start,end>0,start<1 else{return Path()}
    if start<=0 && end>=1 {return self}
    var segments:[(CGPoint,CGPoint,Double,Bool)]=[]
    var point=CGPoint.zero,origin=point,move=true,length=0.0
    func add(_ to:CGPoint) {
      let span=point.distance(to)
      if span>0 && span.isFinite {
        length+=span
        segments.append((point,to,length,move))
        move=false
      }
      point=to
    }
    func cubic(_ p:CGPoint,_ a:CGPoint,_ b:CGPoint,_ q:CGPoint,_ depth:Int) {
      let span=p.distance(a)+a.distance(b)+b.distance(q)
      if depth>=9 || !span.isFinite || span-p.distance(q)<=max(0.000001,span*0.0003) {
        add(q)
        return
      }
      let pa=p.between(a,0.5),ab=a.between(b,0.5),bq=b.between(q,0.5)
      let left=pa.between(ab,0.5),right=ab.between(bq,0.5),mid=left.between(right,0.5)
      cubic(p,pa,left,mid,depth+1)
      cubic(mid,right,bq,q,depth+1)
    }
    forEach {
      switch $0 {
      case .move(let p):origin=p;point=p;move=true
      case .line(let p):add(p)
      case .quadCurve(let p,let c):cubic(point,point.between(c,2/3.0),p.between(c,2/3.0),p,0)
      case .curve(let p,let a,let b):cubic(point,a,b,p,0)
      case .closeSubpath:add(origin);move=true
      }
    }
    var path=Path(),previous=0.0
    let low=max(0,start)*length,high=min(1,end)*length
    for (a,b,next,new) in segments {
      if previous>=high{break}
      if next>low && next>previous {
        let span=next-previous
        if new || path.isEmpty {path.move(to:a.between(b,max(0,(low-previous)/span)))}
        path.addLine(to:a.between(b,min(1,(high-previous)/span)))
      }
      previous=next
    }
    return path
  }
}
