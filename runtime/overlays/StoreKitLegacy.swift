#sourceLocation(file:"PocketSwift+StoreKitLegacy.swift",line:1)
// Legacy StoreKit delegates receive a finite empty catalog. Real purchase
// successes, receipts, payments and restore entitlements are never produced.
struct SKProduct {
  let productIdentifier:String
  var localizedTitle:String {productIdentifier}
  var localizedDescription:String {""}
  var price:NSDecimalNumber {.zero}
  var priceLocale:Locale {.current}
}
struct SKProductsResponse {
  let products:[SKProduct]=[]
  let invalidProductIdentifiers:[String]
}
protocol SKRequestDelegate:AnyObject {}
protocol SKProductsRequestDelegate:SKRequestDelegate {
  func productsRequest(_ request:SKProductsRequest,didReceive response:SKProductsResponse)
}
final class SKProductsRequest {
  private let identifiers:Set<String>
  private var cancelled=false
  weak var delegate:(any SKProductsRequestDelegate)?
  init(productIdentifiers:Set<String>){identifiers=productIdentifiers}
  func start(){
    SwiftUI.DispatchQueue.main.async{
      guard !self.cancelled else{return}
      self.delegate?.productsRequest(self,didReceive:.init(invalidProductIdentifiers:self.identifiers.sorted()))
    }
  }
  func cancel(){cancelled=true}
}
struct SKPayment {
  let productIdentifier:String
  init(product:SKProduct){productIdentifier=product.productIdentifier}
}
enum SKPaymentTransactionState {case purchasing,purchased,failed,restored,deferred}
final class SKPaymentTransaction {
  let payment:SKPayment
  var transactionState:SKPaymentTransactionState {.failed}
  var transactionIdentifier:String? {nil}
  var error:Error? {NSError(domain:"SKErrorDomain",code:4)}
  init(_ payment:SKPayment){self.payment=payment}
}
protocol SKPaymentTransactionObserver:AnyObject {
  func paymentQueue(_ queue:SKPaymentQueue,updatedTransactions transactions:[SKPaymentTransaction])
}
final class SKPaymentQueue {
  private static let queue=SKPaymentQueue()
  private struct Listener {weak var observer:(any SKPaymentTransactionObserver)?}
  private var observers=[Listener]()
  static func `default`()->SKPaymentQueue {queue}
  static func canMakePayments()->Bool {false}
  func add(_ observer:any SKPaymentTransactionObserver){
    remove(observer)
    observers.append(Listener(observer:observer))
  }
  func remove(_ observer:any SKPaymentTransactionObserver){
    observers.removeAll{$0.observer==nil || $0.observer===observer}
  }
  func add(_ payment:SKPayment){
    SwiftUI.DispatchQueue.main.async{
      let transaction=SKPaymentTransaction(payment)
      for listener in self.observers{listener.observer?.paymentQueue(self,updatedTransactions:[transaction])}
    }
  }
  func finishTransaction(_ transaction:SKPaymentTransaction){}
}
