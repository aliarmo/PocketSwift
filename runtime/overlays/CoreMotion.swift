#sourceLocation(file:"PocketSwift+CoreMotion.swift",line:1)
// Browser-controlled attitude in radians. No sensor permission is requested.
struct CMAttitudeReferenceFrame:OptionSet {
  let rawValue:UInt
  static let xArbitraryZVertical=Self(rawValue:1)
}
struct CMAcceleration {let x,y,z:Double}
struct CMRotationRate {let x,y,z:Double}
struct CMQuaternion {let x,y,z,w:Double}
struct CMRotationMatrix {let m11,m12,m13,m21,m22,m23,m31,m32,m33:Double}

final class CMAttitude {
  private(set) var quaternion:CMQuaternion
  init(pitch:Double=0,roll:Double=0,yaw:Double=0){
    let cr=cos(roll/2),sr=sin(roll/2),cp=cos(pitch/2),sp=sin(pitch/2)
    let cy=cos(yaw/2),sy=sin(yaw/2)
    quaternion=CMQuaternion(x:sr*cp*cy-cr*sp*sy,y:cr*sp*cy+sr*cp*sy,
                            z:cr*cp*sy-sr*sp*cy,w:cr*cp*cy+sr*sp*sy)
  }
  var rotationMatrix:CMRotationMatrix{
    let q=quaternion,x=q.x,y=q.y,z=q.z,w=q.w
    return CMRotationMatrix(m11:1-2*(y*y+z*z),m12:2*(x*y-w*z),m13:2*(x*z+w*y),
      m21:2*(x*y+w*z),m22:1-2*(x*x+z*z),m23:2*(y*z-w*x),
      m31:2*(x*z-w*y),m32:2*(y*z+w*x),m33:1-2*(x*x+y*y))
  }
  var pitch:Double{asin(max(-1,min(1,-rotationMatrix.m31)))}
  var roll:Double{let m=rotationMatrix;return atan2(m.m32,m.m33)}
  var yaw:Double{let m=rotationMatrix;return atan2(m.m21,m.m11)}
  func copy()->Any{let value=CMAttitude();value.quaternion=quaternion;return value}
  func multiply(byInverseOf attitude:CMAttitude){
    let a=quaternion,b=attitude.quaternion
    quaternion=CMQuaternion(x:a.x*b.w-a.w*b.x-a.y*b.z+a.z*b.y,
      y:a.y*b.w-a.w*b.y-a.z*b.x+a.x*b.z,
      z:a.z*b.w-a.w*b.z-a.x*b.y+a.y*b.x,
      w:a.w*b.w+a.x*b.x+a.y*b.y+a.z*b.z)
  }
}
final class CMDeviceMotion {
  let attitude:CMAttitude
  let timestamp=SwiftUI.uptime()
  let userAcceleration=CMAcceleration(x:0,y:0,z:0)
  var gravity:CMAcceleration{
    let m=attitude.rotationMatrix
    return CMAcceleration(x:-m.m31,y:-m.m32,z:-m.m33)
  }
  init(){
    let tilt=SwiftUI.previewTilt
    attitude=CMAttitude(pitch:tilt.pitch,roll:tilt.roll,yaw:tilt.yaw)
  }
}

typealias CMDeviceMotionHandler=(CMDeviceMotion?,Error?)->Void
final class CMMotionManager {
  private static var observers=[ObjectIdentifier:()->Void]()
  private var handler:CMDeviceMotionHandler?
  private var timer:SwiftUI.Timer?
  let isDeviceMotionAvailable=true
  var deviceMotionUpdateInterval:TimeInterval=1.0/60.0 {didSet{if isDeviceMotionActive{schedule()}}}
  private(set) var isDeviceMotionActive=false
  private(set) var deviceMotion:CMDeviceMotion?
  static func availableAttitudeReferenceFrames()->CMAttitudeReferenceFrame{.xArbitraryZVertical}
  func startDeviceMotionUpdates(using frame:CMAttitudeReferenceFrame = .xArbitraryZVertical){
    startDeviceMotionUpdates(using:frame,to:.main){_,_ in}
  }
  func startDeviceMotionUpdates(using frame:CMAttitudeReferenceFrame = .xArbitraryZVertical,
      to queue:SwiftUI.DispatchQueue,withHandler handler:@escaping CMDeviceMotionHandler){
    stopDeviceMotionUpdates()
    isDeviceMotionActive=true
    self.handler=handler
    Self.observers[ObjectIdentifier(self)]={[weak self] in
      self?.schedule()
      self?.sample()
    }
    SwiftUI.tiltDidChange={for observer in Array(Self.observers.values){observer()}}
    schedule()
    queue.async{[weak self] in self?.sample()}
  }
  private func schedule(){
    timer?.invalidate()
    timer=nil
    guard SwiftUI.previewTilt.stream,isDeviceMotionActive else{return}
    timer=SwiftUI.Timer.scheduledTimer(withTimeInterval:max(1.0/120,deviceMotionUpdateInterval),repeats:true){
      [weak self] _ in self?.sample()
    }
  }
  private func sample(){
    guard isDeviceMotionActive else{return}
    deviceMotion=CMDeviceMotion()
    handler?(deviceMotion,nil)
  }
  func stopDeviceMotionUpdates(){
    timer?.invalidate()
    timer=nil
    isDeviceMotionActive=false
    handler=nil
    deviceMotion=nil
    Self.observers.removeValue(forKey:ObjectIdentifier(self))
  }
  deinit{stopDeviceMotionUpdates()}
}
