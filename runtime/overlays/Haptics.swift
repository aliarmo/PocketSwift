#sourceLocation(file:"PocketSwift+Haptics.swift",line:1)
enum CHHapticError:Error{case notSupported}
let CHHapticTimeImmediate:Double=0
struct CHHapticDeviceCapability{
  let supportsHaptics=false,supportsAudio=false
}
struct CHHapticEventParameter{
  enum ID{case hapticIntensity,hapticSharpness,attackTime,decayTime,releaseTime,sustained}
  let parameterID:ID
  let value:Float
}
struct CHHapticEvent{
  enum EventType{case hapticTransient,hapticContinuous}
  let eventType:EventType
  let parameters:[CHHapticEventParameter]
  let relativeTime,duration:Double
  init(eventType:EventType,parameters:[CHHapticEventParameter],relativeTime:Double,duration:Double=0){
    self.eventType=eventType;self.parameters=parameters;self.relativeTime=relativeTime;self.duration=duration
  }
}
struct CHHapticParameterCurve{
  struct ControlPoint{let relativeTime:Double;let value:Float}
  enum ID{case hapticIntensityControl,hapticSharpnessControl}
  let parameterID:ID
  let controlPoints:[ControlPoint]
  let relativeTime:Double
}
struct CHHapticPattern{
  init(events:[CHHapticEvent],parameters:[CHHapticDynamicParameter])throws{throw CHHapticError.notSupported}
  init(events:[CHHapticEvent],parameterCurves:[CHHapticParameterCurve])throws{throw CHHapticError.notSupported}
}
struct CHHapticDynamicParameter{
  let parameterID:CHHapticParameterCurve.ID
  let value:Float
  let relativeTime:Double
}
protocol CHHapticPatternPlayer {func start(atTime:Double)throws}
final class CHHapticEngine {
  var isAutoShutdownEnabled=false
  static func capabilitiesForHardware()->CHHapticDeviceCapability{CHHapticDeviceCapability()}
  init()throws{throw CHHapticError.notSupported}
  func start()throws{throw CHHapticError.notSupported}
  func stop()async throws{}
  func makePlayer(with pattern:CHHapticPattern)throws->any CHHapticPatternPlayer{throw CHHapticError.notSupported}
}
