#sourceLocation(file:"PocketSwift+LocalAuthentication.swift",line:1)
// No enrollment, authentication prompts, passcodes or simulated success.
enum LAPolicy:Int{case deviceOwnerAuthenticationWithBiometrics=1,deviceOwnerAuthentication=2}
enum LABiometryType:Int{case none,touchID,faceID,opticID}
enum LAError:Int,Error{case authenticationFailed = -1,userCancel = -2,passcodeNotSet = -5,biometryNotAvailable = -6,biometryNotEnrolled = -7,biometryLockout = -8}
final class LAContext {
  var localizedCancelTitle:String?
  var localizedFallbackTitle:String?
  var localizedReason=""
  var biometryType:LABiometryType{.none}
  var interactionNotAllowed=false
  private var unavailable:NSError{
    NSError(domain:"com.apple.LocalAuthentication",code:LAError.biometryNotAvailable.rawValue,
      userInfo:[NSLocalizedDescriptionKey:"Device authentication is unavailable in the preview."])
  }
  func canEvaluatePolicy(_ policy:LAPolicy,error:UnsafeMutablePointer<NSError?>?)->Bool{
    error?.pointee=unavailable
    return false
  }
  func evaluatePolicy(_ policy:LAPolicy,localizedReason:String,reply:@escaping(Bool,Error?)->Void){
    reply(false,unavailable)
  }
  func evaluatePolicy(_ policy:LAPolicy,localizedReason:String) async throws->Bool{throw unavailable}
  func invalidate(){}
}
