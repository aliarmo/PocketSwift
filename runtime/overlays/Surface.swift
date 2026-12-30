#sourceLocation(file:"PocketSwift+Surface.swift",line:1)
// The supplied function runs in Swift. The view sends heights on a uniform
// grid so changing the camera needs no calls back into the application.
struct Chart3DPose:Equatable {
  var azimuth:Angle
  var inclination:Angle
  static let `default`=Self(azimuth:.degrees(35),inclination:.degrees(27))
}
struct SurfacePlot {
  enum Style {
    case heightBased(Gradient),normalBased
  }
  let x,y,z:String
  let evaluate:(Double,Double)->Double
  private(set) var style:Style?
  init(x:String,y:String,z:String,_ function:@escaping(Double,Double)->Double){
    self.x=x;self.y=y;self.z=z;evaluate=function
  }
  func foregroundStyle(_ style:Style)->Self{
    var copy=self
    copy.style=style
    return copy
  }
}
private struct SurfaceData:Encodable {
  let surface:Int
  let heights:[Int16]
  let labels:[String]
  let domain:[Double]
  let pose:[Double]
  let gradient:String
  let normal:Bool
}
struct Chart3D:SwiftUI.View {
  private let plot:SurfacePlot
  private var binding:Binding<Chart3DPose>?
  @State private var local=Chart3DPose.default
  init(content:()->SurfacePlot){plot=content()}
  func chart3DPose(_ pose:Binding<Chart3DPose>)->Self{var copy=self;copy.binding=pose;return copy}
  func chart3DPose(_ pose:Chart3DPose)->Self{chart3DPose(.constant(pose))}
  var body:some SwiftUI.View{
    let camera=binding ?? $local
    SurfacePreview(plot:plot,pose:camera)
  }
}
private struct SurfacePreview:SwiftUI.Primitive {
  let plot:SurfacePlot
  let pose:Binding<Chart3DPose>
  func emit(_ parent:UInt32,_ key:UInt64){
    let chart=chartSettings.dataset
    let depth=chartSettings.depthRange ?? (-1...1)
    let start=chart.start ?? -1, end=chart.end ?? 1
    let count=49
    var values=[Double]()
    var low=Double.infinity,high = -Double.infinity
    let dx=(end-start)/Double(count-1)
    let dz=(depth.upperBound-depth.lowerBound)/Double(count-1)
    values.reserveCapacity(count*count)
    for j in 0..<count {
      for i in 0..<count {
        let value=plot.evaluate(start+Double(i)*dx,depth.lowerBound+Double(j)*dz)
        if value.isFinite{low=min(value,low);high=max(value,high)}
        values.append(value)
      }
    }
    let minimum=chart.lower ?? (low.isFinite ? low:-1)
    let maximum=chart.upper ?? (high.isFinite ? high:1)
    let mid=minimum/2+maximum/2
    let half=maximum==minimum ? 1:maximum/2-minimum/2
    let samples:[Int16]=values.map {y in
      let position=(y-mid)/half
      if !position.isFinite{return Int16.min}
      return Int16((max(-3,min(3,position))*10000).rounded())
    }
    let gradient:String,normal:Bool
    switch plot.style{
    case let .heightBased(palette):gradient=palette.fields;normal=false
    case .normalBased:gradient="";normal=true
    case nil:gradient=Gradient(colors:[.indigo,.blue,.mint,.yellow]).fields;normal=false
    }
    let domain=[start,end,minimum,maximum,depth.lowerBound,depth.upperBound]
    let labels=[chart.xTitle?.text ?? plot.x,chart.yTitle?.text ?? plot.y,chartSettings.depthLabel ?? plot.z]
    let camera=pose.wrappedValue
    let result=SurfaceData(surface:count,heights:samples,labels:labels,domain:domain,
      pose:[camera.azimuth.radians,camera.inclination.radians],gradient:gradient,normal:normal)
    let codec=JSONEncoder()
    codec.outputFormatting = .sortedKeys
    guard let data=try? codec.encode(result) else{return}
    PocketElement(.chart,String(decoding:data,as:UTF8.self)){event in
      guard event.phase==0,event.x.isFinite,event.y.isFinite else{return}
      pose.wrappedValue=Chart3DPose(azimuth:.radians(event.x),inclination:.radians(event.y))
    }.emit(parent,key)
  }
}
extension SwiftUI.View {
  func chartZScale(domain:ClosedRange<Double>)->some SwiftUI.View {
    configureChart{$0.depthRange=domain}
  }
  func chartZScale<T:BinaryInteger>(domain:ClosedRange<T>)->some SwiftUI.View {
    chartZScale(domain:Double(domain.lowerBound)...Double(domain.upperBound))
  }
  func chartZAxisLabel(_ title:String)->some SwiftUI.View{configureChart{$0.depthLabel=title}}
}
