#sourceLocation(file:"PocketSwift+PassKit.swift",line:1)
// A local target/action control. It never accepts payment data or creates
// a session, token, receipt or successful authorization.
enum PKPaymentButtonType {case plain,buy,setUp,inStore,donate,checkout,book,subscribe,reload,addMoney,topUp,order,rent,support,contribute,tip,continueButton}
enum PKPaymentButtonStyle {case automatic,black,white,whiteOutline}
final class PKPaymentButton:SwiftUI.UIButton {
  convenience init(paymentButtonType:PKPaymentButtonType,paymentButtonStyle:PKPaymentButtonStyle){
    self.init(type:.system)
    setTitle("Apple Pay · Preview",for:.normal)
  }
}
enum PKPaymentAuthorizationController {
  static func canMakePayments()->Bool {false}
}
typealias PKPaymentAuthorizationViewController=PKPaymentAuthorizationController
