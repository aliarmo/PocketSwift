#sourceLocation(file: "PocketSwift+Authorization.swift", line: 1)
// The preview has no credential store and cannot request authentication.
// Keep no request payloads. The app always observes system cancellation.
protocol ASAuthorizationControllerDelegate: AnyObject {}
struct ASWebAuthenticationSessionError:Error {
  enum Code:Int {case canceledLogin=1,presentationContextNotProvided,presentationContextInvalid}
  let code:Code
}
struct WebAuthenticationSession:Sendable {
  func authenticate(using url:URL,callbackURLScheme:String,
                    preferredBrowserSession:BrowserSession = .shared) async throws->URL {
    throw ASWebAuthenticationSessionError(code:.canceledLogin)
  }
  enum BrowserSession {case shared,ephemeral}
}
extension SwiftUI.EnvironmentValues{
  var webAuthenticationSession:WebAuthenticationSession{.init()}
}
protocol ASAuthorizationControllerPresentationContextProviding: AnyObject {}
struct ASAuthorizationRequest {}
protocol ASAuthorizationCredential {}
struct ASAuthorization {let credential:any ASAuthorizationCredential}
struct ASAuthorizationAppleIDCredential:ASAuthorizationCredential {
  let user:String
  var fullName:PersonNameComponents? {nil}
  var email:String? {nil}
  var identityToken:Data? {nil}
  var authorizationCode:Data? {nil}
}
enum ASAuthorizationScope:Hashable {case fullName,email}
final class ASAuthorizationAppleIDRequest {
  var requestedScopes:[ASAuthorizationScope]?
  var nonce:String?
  var state:String?
}
struct ASAuthorizationAppleIDProvider {
  enum CredentialState {case authorized,revoked,notFound,transferred}
  func createRequest()->ASAuthorizationAppleIDRequest {.init()}
  func getCredentialState(forUserID id:String,completion:@escaping (CredentialState,Error?)->Void){
    SwiftUI.DispatchQueue.main.async{completion(.notFound,nil)}
  }
}
enum SignInWithAppleButtonStyle {case black,white,whiteOutline}
struct SignInWithAppleButton:SwiftUI.View {
  enum Label:String {case signIn="Sign in with Apple",signUp="Sign up with Apple",`continue`="Continue with Apple"}
  let title:Label
  let request:(ASAuthorizationAppleIDRequest)->Void
  let finish:(Result<ASAuthorization,Error>)->Void
  init(_ label:Label = .signIn,onRequest:@escaping (ASAuthorizationAppleIDRequest)->Void,
       onCompletion:@escaping (Result<ASAuthorization,Error>)->Void){
    title=label;request=onRequest;finish=onCompletion
  }
  var body:some SwiftUI.View {
    SwiftUI.Button(title.rawValue+" · Preview"){
      request(.init())
      finish(.failure(ASAuthorizationError(code:.canceled)))
    }.buttonStyle(.borderedProminent).tint(.primary)
  }
}
extension SwiftUI.View {
  func signInWithAppleButtonStyle(_ style:SignInWithAppleButtonStyle)->Self{self}
}
struct ASAuthorizationController {
  struct RequestOptions: OptionSet {
    let rawValue: Int
    static let preferImmediatelyAvailableCredentials = Self(rawValue: 1)
  }
}
struct ASAuthorizationError: LocalizedError {
  enum Code { case canceled, failed, notHandled, unknown }
  let code: Code
  var errorDescription: String? { "Authentication is unavailable in the browser preview." }
}
struct ASAuthorizationPasswordProvider {
  func createRequest() -> ASAuthorizationRequest { .init() }
}
struct ASAuthorizationPlatformPublicKeyCredentialProvider {
  init(relyingPartyIdentifier: String) {}
  func createCredentialAssertionRequest(challenge: Data) -> ASAuthorizationRequest { .init() }
  func createCredentialRegistrationRequest(challenge: Data, name: String, userID: Data) -> ASAuthorizationRequest { .init() }
}
enum ASAuthorizationResult {
  struct Password { let user: String }
  struct Assertion { let userID: Data }
  struct Registration {}
  case password(Password)
  case passkeyAssertion(Assertion)
  case passkeyRegistration(Registration)
  case unavailable
}
struct AuthorizationController {
  func performRequests(_ requests: [ASAuthorizationRequest],
                       options: ASAuthorizationController.RequestOptions = []) async throws -> ASAuthorizationResult {
    throw ASAuthorizationError(code: .canceled)
  }
}
extension SwiftUI.EnvironmentValues {
  var authorizationController: AuthorizationController { .init() }
}
