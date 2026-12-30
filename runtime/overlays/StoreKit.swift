#sourceLocation(file: "PocketSwift+StoreKit.swift", line: 1)
// Empty storefront. No purchase can complete, no entitlement is granted
// and no App Store or payment API is contacted by this browser target.
private func emptyStoreStream<Element>() -> AsyncStream<Element> {
  AsyncStream { $0.finish() }
}

enum StoreKitError: LocalizedError {
  case notAvailableInStorefront, userCancelled, unknown
  var errorDescription: String? { "The App Store is unavailable in the browser preview." }
}
enum VerificationResult<Value> {
  case verified(Value), unverified(Value, StoreKitError)
  var payloadValue: Value {
    get throws {
      switch self {
      case .verified(let result): return result
      case .unverified(_, let error): throw error
      }
    }
  }
  var unsafePayloadValue: Value {
    switch self {
    case .verified(let result), .unverified(let result,_): return result
    }
  }
}

enum StoreKit {
  struct Transaction: Identifiable, Equatable {
    let id: UInt64
    let productID: String
    let productType: Product.ProductType
    let purchaseDate: Date
    let revocationDate, expirationDate: Date?
    enum RevocationReason: String {case developerIssue,otherIssue
      var localizedDescription: String {rawValue}
    }
    let revocationReason: RevocationReason? = nil
    let purchasedQuantity: Int = 1
    static var unfinished: AsyncStream<VerificationResult<Self>> { emptyStoreStream() }
    static var updates: AsyncStream<VerificationResult<Self>> { emptyStoreStream() }
    static var currentEntitlements: AsyncStream<VerificationResult<Self>> { emptyStoreStream() }
    static var all: AsyncStream<VerificationResult<Self>> { emptyStoreStream() }
    static func currentEntitlement(for productID: String) async -> VerificationResult<Self>? { nil }
    static func latest(for productID: String) async -> VerificationResult<Self>? { nil }
    func finish() async {}
    enum RefundRequestStatus { case success, userCancelled }
  }
}

struct Product: Identifiable, Equatable {
  enum ProductType { case autoRenewable, consumable, nonConsumable, nonRenewable }
  struct SubscriptionPeriod: Equatable {
    enum Unit: String {
      case day, week, month, year
      var localizedDescription: String { rawValue }
      func formatted(_ style: UnitFormatStyle) -> String { rawValue }
    }
    let value: Int
    let unit: Unit
  }
  struct UnitFormatStyle {}
  struct SubscriptionInfo: Equatable {
    enum RenewalState { case subscribed, expired, inGracePeriod, inBillingRetryPeriod, revoked }
    struct RenewalInfo {
      let currentProductID: String
      let autoRenewPreference: String?
    }
    struct Status {
      let state: RenewalState
      let transaction: VerificationResult<StoreKit.Transaction>
      let renewalInfo: VerificationResult<RenewalInfo>
      static var updates: AsyncStream<Self> { emptyStoreStream() }
    }
    var groupLevel:Int {0}
    let subscriptionGroupID: String
    let subscriptionPeriod: SubscriptionPeriod
    var isEligibleForIntroOffer: Bool { get async { false } }
    var status: [Status] { get async throws { [] } }
    static func status(for group: String) async throws -> [Status] { [] }
  }
  enum PurchaseResult {
    case success(VerificationResult<StoreKit.Transaction>)
    case userCancelled, pending
  }
  let id, displayName, displayPrice, description: String
  let price: Decimal
  let type: ProductType
  let subscription: SubscriptionInfo?
  let priceFormatStyle: Decimal.FormatStyle.Currency
  var subscriptionPeriodUnitFormatStyle: UnitFormatStyle { .init() }
  static func products<IDs: Collection>(for identifiers: IDs) async throws -> [Product] where IDs.Element == String { [] }
  func purchase() async throws -> PurchaseResult { .userCancelled }
  static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

struct Storefront {
  static var current: Self? { get async { nil } }
  static var updates: AsyncStream<Self> { emptyStoreStream() }
}
struct Message {
  static var messages: AsyncStream<Self> { emptyStoreStream() }
}
struct DisplayMessageAction {
  func callAsFunction(_ message: Message) throws { throw StoreKitError.notAvailableInStorefront }
}
extension SwiftUI.EnvironmentValues {
  var displayStoreKitMessage: DisplayMessageAction { .init() }
}
enum AppStore {
  static func sync() async throws { throw StoreKitError.notAvailableInStorefront }
}
extension SwiftUI.View {
  func manageSubscriptionsSheet(isPresented: SwiftUI.Binding<Bool>,subscriptionGroupID:String?=nil) -> some SwiftUI.View {
    alert("The App Store is unavailable in the browser preview", isPresented: isPresented) {
      SwiftUI.Button("OK") { isPresented.wrappedValue = false }
    }
  }
  func refundRequestSheet(for transactionID: UInt64, isPresented: SwiftUI.Binding<Bool>,
    onDismiss: @escaping (Result<StoreKit.Transaction.RefundRequestStatus, Swift.Error>) -> Void
  ) -> some SwiftUI.View {
    alert("Refunds are unavailable in the browser preview", isPresented: isPresented) {
      SwiftUI.Button("OK") {
        isPresented.wrappedValue = false
        onDismiss(.failure(StoreKitError.notAvailableInStorefront))
      }
    }
  }
}

extension SwiftUI.View {
  func offerCodeRedemption(isPresented:SwiftUI.Binding<Bool>,
    onCompletion:@escaping (Result<Void,Swift.Error>)->Void) -> some SwiftUI.View {
    alert("Offer codes are unavailable in the browser preview",isPresented:isPresented) {
      SwiftUI.Button("OK"){
        isPresented.wrappedValue=false
        onCompletion(.failure(StoreKitError.notAvailableInStorefront))
      }
    }
  }
}

// An unavailable service must still finish observers. Leaving a
// subscription task at .loading can block an app's entire content tree.
enum EntitlementTaskState<Value> {
  case loading, success(Value), failure(Error)
  var value:Value? {if case let .success(value)=self{return value};return nil}
  func map<T>(_ transform:(Value) async->T) async -> EntitlementTaskState<T> {
    switch self {
    case .loading:return .loading
    case let .success(value):return .success(await transform(value))
    case let .failure(error):return .failure(error)
    }
  }
}

private struct StoreNotice:SwiftUI.View {
  var body:some SwiftUI.View {
    SwiftUI.Label("App Store unavailable in this preview",systemImage:"bag")
      .font(.footnote).foregroundStyle(.secondary).padding()
  }
}
enum StoreRelationship { case all,upgrade,downgrade,crossgrade,current }
enum StoreButtonKind { case redeemCode,cancellation,restorePurchases,policies,signIn }
enum SubscriptionButtonLabel { case automatic,multiline,singleLine }
enum PreviewProductStyle { case automatic,compact,regular,large }
enum StoreBackground { case subscriptionStoreFullHeight,subscriptionStoreHeader,subscriptionStore }
struct SubscriptionStoreView:SwiftUI.View {
  private let promotion:SwiftUI.Group
  @SwiftUI.Environment(\.dismiss) private var dismiss
  init(groupID:String,visibleRelationships:StoreRelationship = .all,
    @SwiftUI.ViewBuilder marketingContent:()->SwiftUI.Group = {SwiftUI.Group([])}){
    promotion=marketingContent()
  }
  var body:some SwiftUI.View {
    SwiftUI.VStack(spacing:0) {
      SwiftUI.ScrollView {promotion}
      StoreNotice()
      SwiftUI.Button("Close"){dismiss()}.padding(.bottom)
    }
  }
}
enum PreviewProductState<Value> {
  case loading,unavailable,success(Value),failure(Error)
}
struct ProductViewStyleConfiguration {
  typealias State=PreviewProductState<Product>
  let state:State
  let icon:SwiftUI.Group
  let id:String
}
@MainActor @preconcurrency protocol ProductViewStyle {
  associatedtype Body:SwiftUI.View
  typealias Configuration=ProductViewStyleConfiguration
  @SwiftUI.ViewBuilder func makeBody(configuration:Configuration)->Body
}
private enum ProductDisplayKey:SwiftUI.EnvironmentKey {
  static let defaultValue=PreviewProductStyle.automatic
}
extension SwiftUI.EnvironmentValues {
  fileprivate var previewProductDisplay:PreviewProductStyle{
    get{self[ProductDisplayKey.self]}
    set{self[ProductDisplayKey.self]=newValue}
  }
}
struct ProductView:SwiftUI.View {
  private let configuration:ProductViewStyleConfiguration
  @Environment(\.previewProductDisplay) private var style
  init(id:String,@SwiftUI.ViewBuilder icon:()->SwiftUI.Group = {SwiftUI.Group([])}){
    configuration = .init(state:.unavailable,icon:icon(),id:id)
  }
  init(id:String,@SwiftUI.ViewBuilder icon:(PreviewProductState<SwiftUI.Image>)->SwiftUI.Group,
       @SwiftUI.ViewBuilder placeholderIcon:()->SwiftUI.Group){
    configuration = .init(state:.unavailable,icon:icon(.unavailable),id:id)
  }
  init(_ configuration:ProductViewStyleConfiguration){self.configuration=configuration}
  func productViewStyle<Style:ProductViewStyle>(_ style:Style)->some SwiftUI.View{
    style.makeBody(configuration:configuration)
  }
  var body:some SwiftUI.View {
    if style == .compact {
      SwiftUI.HStack{configuration.icon.frame(width:44,height:44);StoreNotice()}
    }else if style == .large{
      SwiftUI.VStack(spacing:16){configuration.icon;StoreNotice()}.padding()
    }else{
      SwiftUI.VStack{configuration.icon;StoreNotice()}
    }
  }
}
extension SwiftUI.View {
  func subscriptionStatusTask(for groupID:String,
    @_inheritActorContext action:@escaping @Sendable (EntitlementTaskState<[Product.SubscriptionInfo.Status]>) async->Void
  )->some SwiftUI.View {
    task(id:groupID){await action(.failure(StoreKitError.notAvailableInStorefront))}
  }
  func containerBackground(for placement:StoreBackground,@SwiftUI.ViewBuilder content:()->SwiftUI.Group)->some SwiftUI.View {
    background(content())
  }
  // There are no App Store buttons, products or picker options in this
  // storefront, so no purchase-specific closures should run.
  func storeButton(_ visibility:SwiftUI.Visibility,for kind:StoreButtonKind...)->Self{self}
  func subscriptionStoreControlIcon(@SwiftUI.ViewBuilder icon:(Product,Product.SubscriptionInfo)->SwiftUI.Group)->Self{self}
  func subscriptionStoreButtonLabel(_ label:SubscriptionButtonLabel)->Self{self}
  func subscriptionStorePickerItemBackground<S:SwiftUI.ShapeStyle>(_ background:S)->Self{self}
  func productViewStyle(_ style:PreviewProductStyle)->some SwiftUI.View{
    environment(\.previewProductDisplay,style)
  }
}
