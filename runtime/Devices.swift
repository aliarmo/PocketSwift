import struct FoundationEssentials.Locale
import struct FoundationEssentials.Calendar
import struct FoundationEssentials.Data
import struct FoundationEssentials.TimeZone
import WASILibc
// Device operations use handles local to the preview. Only explicit
// loadTransferable calls read image data into Swift.
struct NSKeyValueChangeKey:Hashable {
  let rawValue:String
  static let newKey=Self(rawValue:"new"),oldKey=Self(rawValue:"old")
}
struct NSKeyValueObservingOptions:OptionSet {
  let rawValue:Int
  static let new=Self(rawValue:1),old=Self(rawValue:2),initial=Self(rawValue:4)
}
open class NSObject: Hashable {
  public init() {}
  open var hash:Int { ObjectIdentifier(self).hashValue }
  open func isEqual(_ object:Any?) -> Bool { self === (object as? NSObject) }
  public static func == (lhs:NSObject,rhs:NSObject) -> Bool { lhs.isEqual(rhs) }
  public func hash(into hasher:inout Hasher) { hasher.combine(hash) }
  func observeValue(forKeyPath keyPath:String?,of object:Any?,change:[NSKeyValueChangeKey:Any]?,context:UnsafeMutableRawPointer?){}
}
protocol ObservableObject: AnyObject {}
// Match the autoclosure lifetime of an owned model. Constructing a view
// during layout must not start a second observer, timer or network request.
@propertyWrapper final class StateObject<Model: ObservableObject>: Slot {
  private var factory:(()->Model)?
  private var instance:Model?
  init(wrappedValue make:@autoclosure @escaping ()->Model){factory=make}
  var wrappedValue:Model{
    if let instance{return instance}
    let model=factory!()
    factory=nil
    instance=model
    return model
  }
  var projectedValue:Binding<Model>{Binding(get:{self.wrappedValue},set:{_ in})}
  func attach(_ key:UInt64){
    instance=retainObject(key){self.wrappedValue}
    factory=nil
  }
}

struct ImageResource:Hashable {let name:String}
struct ColorResource:Hashable {let name:String}
extension Image {
  init(_ resource:ImageResource){self.init(resource.name)}
}
extension Color {
  init(_ resource:ColorResource){self.init(resource.name)}
}
extension UIColor {
  init(resource:ColorResource){self.init(Color(resource))}
  static var lightGray:Self{Self(white:2/3.0,alpha:1)}
  static var darkGray:Self{Self(white:1/3.0,alpha:1)}
}
class UIImage {
  private(set) var images:[UIImage]?
  private(set) var duration=0.0
  static func animatedImage(with images:[UIImage],duration:Double)->UIImage?{
    guard let first=images.first else{return nil}
    let image=UIImage(token:first.token,size:first.size)
    image.images=images
    image.duration=max(0,duration)
    image.assetName=first.assetName
    image.symbol=first.symbol
    image.cgImage=first.cgImage
    return image
  }
  enum SymbolScale {case `default`,unspecified,small,medium,large}
  class Configuration {}
  final class SymbolConfiguration:Configuration {
    let scale:SymbolScale
    init(scale:SymbolScale){self.scale=scale}
  }
  var configuration:Configuration?
  var containsWindow=false
  var imageSource:Data?
  static var assets = [String:String]()
  var assetName:String?
  var cgImage: CGImage?
  var scale:CGFloat{
    guard let cgImage,size.width>0 else{return 1}
    return Double(cgImage.width)/size.width
  }
  var symbol:String?
  let token: Int
  let size: CGSize
  convenience init() { self.init(token: 0, size: .zero) }
  convenience init(resource:ImageResource){
    self.init(token:0,size:.zero)
    assetName=resource.name
  }
  convenience init?(named name:String) {
    guard let asset = Self.assets[name] else{return nil}
    self.init(token:0,size:.zero)
    assetName=asset
  }
  convenience init?(systemName name:String) {
    guard !name.isEmpty else{return nil}
    self.init(token:0,size:.zero)
    symbol=name
  }
  convenience init?(systemName name:String,withConfiguration configuration:Configuration?) {
    self.init(systemName:name)
    self.configuration=configuration
  }
  init(token: Int, size: CGSize) {
    self.token = token
    self.size = size
  }
  init(_ event: Event) {
    token = Int(event.x)
    size = CGSize(width: event.startX, height: event.startY)
  }
}
enum UIStatusBarStyle {case `default`,lightContent,darkContent}
class UIViewController:UIResponder {
  var modalPresentationStyle = UIModalPresentationStyle.automatic
  weak var presentedFrom:UIViewController?
  var presentationIdentity:UInt64=0
  private let popover=UIPopoverPresentationController()
  var popoverPresentationController:UIPopoverPresentationController?{
    modalPresentationStyle == .popover || self is UIAlertController ? popover:nil
  }
  var preferredStatusBarStyle:UIStatusBarStyle{.default}
  private(set) weak var parent:UIViewController?
  private(set) var children=[UIViewController]()
  var view = UIView(){didSet{oldValue.owningController=nil;view.owningController=self}}
  override init(){super.init();view.owningController=self}
  init(nibName:String?,bundle:Any?){super.init();view.owningController=self}
  override var next:UIResponder?{parent ?? view.superview}
  var navigationController:UINavigationController?{self as? UINavigationController ?? parent?.navigationController}
  var tabBarController:UITabBarController?{self as? UITabBarController ?? parent?.tabBarController}
  func addChild(_ controller:UIViewController){
    guard controller !== self,controller.parent !== self else{return}
    controller.removeFromParent()
    controller.parent=self
    children.append(controller)
  }
  func removeFromParent(){parent?.children.removeAll{$0===self};parent=nil}
  var additionalSafeAreaInsets: UIEdgeInsets = .zero
  func loadView() {}
  private(set) var isViewLoaded=false
  func loadViewIfNeeded(){
    guard !isViewLoaded else{return}
    isViewLoaded=true
    loadView()
    if view.frame.size == .zero{view.frame=UIScreen.main.bounds}
    viewDidLoad()
  }
  func viewDidLoad() {}
  func viewWillAppear(_ animated:Bool){}
  func viewDidAppear(_ animated:Bool){}
  func viewDidLayoutSubviews(){}
  func viewWillDisappear(_ animated:Bool){}
  func viewDidDisappear(_ animated:Bool){}
  func preview() -> PocketElement { view.preview() }
}
// Some generic UIKit factories instantiate T(). Requiring this initializer
// on UIViewController itself would reject subclasses with designated inputs.
class PocketDefaultController:UIViewController {
  required override init(){super.init()}
  override init(nibName:String?,bundle:Any?){super.init(nibName:nibName,bundle:bundle)}
}
class UINavigationController:UIViewController{let navigationBar=UINavigationBar()}
class UITabBarController:UIViewController{let tabBar=UITabBar()}
protocol UINavigationControllerDelegate: AnyObject {}
protocol UIImagePickerControllerDelegate: AnyObject {
  func imagePickerController(
    _ picker: UIImagePickerController,
    didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any])
  func imagePickerControllerDidCancel(_ picker: UIImagePickerController)
}
extension UIImagePickerControllerDelegate {
  func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {}
}
class UIImagePickerController: UIViewController {
  enum SourceType { case camera, photoLibrary, savedPhotosAlbum }
  enum InfoKey: Hashable { case originalImage, editedImage }
  weak var delegate: (any UIImagePickerControllerDelegate & UINavigationControllerDelegate)?
  var sourceType: SourceType = .photoLibrary
  var mediaTypes = ["public.image"]
  var allowsEditing = false
  static func isSourceTypeAvailable(_ type: SourceType) -> Bool {
    type != .camera || cameraAvailable
  }
  override func preview() -> PocketElement {
    PocketElement(.photoPicker, sourceType == .camera ? "camera" : "library") { e in
      if e.x > 0 {
        let photo = UIImage(e)
        self.delegate?.imagePickerController(
          self, didFinishPickingMediaWithInfo: [.originalImage: photo])
      } else {
        self.delegate?.imagePickerControllerDidCancel(self)
      }
    }
  }
}
struct UIViewControllerRepresentableContext<R: UIViewControllerRepresentable> {
  let coordinator: R.Coordinator
  var environment:EnvironmentValues{environmentValues}
}
protocol UIViewControllerRepresentable: Primitive {
  associatedtype UIViewControllerType: UIViewController
  associatedtype Coordinator = Void
  typealias Context = UIViewControllerRepresentableContext<Self>
  func makeCoordinator() -> Coordinator
  func makeUIViewController(context: Context) -> UIViewControllerType
  func updateUIViewController(_ uiViewController: UIViewControllerType, context: Context)
}
extension UIViewControllerRepresentable where Coordinator == Void {
  func makeCoordinator() {}
}
// A representable may re-fetch in a property observer even though the
// database has not changed (for example, showing another list section).
// Keep the signal local to updateUIViewController. Publishing it on every
// frame would cause delegates that enqueue new work to feed back forever.
private(set) var controllerInputsChanged=false
private final class ControllerHost<R: UIViewControllerRepresentable> {
  let context: R.Context
  let controller: R.UIViewControllerType
  private var visible=false
  private var size:CGSize?
  private var inputs:[AnyHashable]?
  init(_ source: R) {
    context = R.Context(coordinator: source.makeCoordinator())
    controller = source.makeUIViewController(context: context)
    controller.loadViewIfNeeded()
  }
  func update(_ source:R){
    let next=Mirror(reflecting:source).children.compactMap{$0.value as? AnyHashable}
    let outer=controllerInputsChanged
    controllerInputsChanged=inputs != next
    inputs=next
    defer{controllerInputsChanged=outer}
    source.updateUIViewController(controller,context:context)
  }
  func present(_ show:Bool){
    let bounds=UIScreen.main.bounds
    let changed=size != bounds.size
    if changed {
      if size==nil && controller.view.frame.size == .zero || controller.view.frame.size==size{
        controller.view.frame=bounds
      }
      size=bounds.size
    }
    if show && !visible {controller.viewWillAppear(false)}
    if changed {controller.viewDidLayoutSubviews()}
    if show && !visible {controller.viewDidAppear(false)}
    if !show && visible {controller.viewWillDisappear(false);controller.viewDidDisappear(false)}
    visible=show
  }
  deinit{if visible{controller.viewWillDisappear(false);controller.viewDidDisappear(false)}}
}
extension UIViewControllerRepresentable {
  func emit(_ parent: UInt32, _ key: UInt64) {
    let host = retainObject(key) { ControllerHost(self) }
    host.update(self)
    host.present(visibleBranch)
    host.controller.preview().emit(parent, key)
  }
}

struct PhotosPickerItem: Equatable, Hashable {
  let itemIdentifier: String?
  let width, height: Double
}
enum PHPickerFilter { case images }
struct PhotosPicker: Primitive {
  let selection: Binding<PhotosPickerItem?>
  let label: Group
  init(
    selection: Binding<PhotosPickerItem?>, matching: PHPickerFilter? = nil,
    @ViewBuilder label: () -> Group
  ) {
    self.selection = selection
    self.label = label()
  }
  init(_ title: String, selection: Binding<PhotosPickerItem?>, matching: PHPickerFilter? = nil) {
    self.init(selection: selection, matching: matching) { Text(title) }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    PocketElement(.photoPicker, "select", label) { e in
      if e.x > 0 {
        selection.wrappedValue = PhotosPickerItem(
          itemIdentifier: String(Int(e.x)), width: e.startX, height: e.startY)
      }
    }.emit(parent, key)
  }
}

struct CLLocationCoordinate2D: Hashable {
  var latitude: Double
  var longitude: Double
}
class CLLocation: Hashable {
  let coordinate: CLLocationCoordinate2D
  let horizontalAccuracy: Double
  init(latitude: Double, longitude: Double, accuracy: Double = 0) {
    coordinate = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    horizontalAccuracy = accuracy
  }
  static func == (lhs: CLLocation, rhs: CLLocation) -> Bool {
    lhs.coordinate == rhs.coordinate && lhs.horizontalAccuracy == rhs.horizontalAccuracy
  }
  func hash(into hasher: inout Hasher) {
    hasher.combine(coordinate)
    hasher.combine(horizontalAccuracy)
  }
  func distance(from other: CLLocation) -> Double {
    let factor = Double.pi / 180
    let a = coordinate.latitude * factor, b = other.coordinate.latitude * factor
    let y = sin((b - a) / 2)
    let x = sin((other.coordinate.longitude - coordinate.longitude) * factor / 2)
    let h = max(0, min(1, y * y + x * x * cos(a) * cos(b)))
    return 12_742_000 * atan2(h.squareRoot(), (1 - h).squareRoot())
  }
}
enum CLAuthorizationStatus {
  case notDetermined, restricted, denied, authorizedAlways, authorizedWhenInUse
}
protocol CLLocationManagerDelegate: AnyObject {
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation])
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error)
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager)
}
extension CLLocationManagerDelegate {
  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {}
  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {}
  func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {}
}
private enum LocationFailure: Error { case denied, unavailable }
class CLPlacemark{
  var locality:String?,country:String?,isoCountryCode:String?
  var administrativeArea:String?,postalCode:String?,name:String?
  var location:CLLocation?
}
class CLGeocoder{
  private var revision=0
  func cancelGeocode(){revision &+= 1}
  func reverseGeocodeLocation(_ location:CLLocation,completionHandler:@escaping([CLPlacemark]?,Error?)->Void){
    // Never send a coordinate to a third party from a local preview.
    let current=revision
    DispatchQueue.main.async{if self.revision==current{completionHandler(nil,LocationFailure.unavailable)}}
  }
  func reverseGeocodeLocation(_ location:CLLocation)async throws->[CLPlacemark]{throw LocationFailure.unavailable}
}
private var pendingLocation: CLLocationManager?
private var attempt = 0
var cameraAvailable = false
let kCLLocationAccuracyBest: Double = -1
let kCLLocationAccuracyNearestTenMeters: Double = 10
let kCLLocationAccuracyHundredMeters: Double = 100
let kCLLocationAccuracyKilometer:Double=1000
class CLLocationManager {
  static func locationServicesEnabled()->Bool{true}
  // Foreground previews can make one explicit request. Never subscribe to
  // continuous host location updates after the prompt has been dismissed.
  func startUpdatingLocation(){
    if pendingLocation === self{wantsLocation=true}else{requestLocation()}
  }
  weak var delegate: (any CLLocationManagerDelegate)?
  private(set) var authorizationStatus: CLAuthorizationStatus = .notDetermined
  private(set) var location: CLLocation?
  var desiredAccuracy: Double = 100
  var allowsBackgroundLocationUpdates=false
  var pausesLocationUpdatesAutomatically=true
  private(set) var monitoringSignificantChanges=false
  // A document preview has no background authorization or continuous
  // location access. Only an explicit foreground request can ask the user.
  static func significantLocationChangeMonitoringAvailable()->Bool{false}
  func requestAlwaysAuthorization(){
    guard authorizationStatus == .notDetermined else{return}
    authorizationStatus = .denied
    DispatchQueue.main.async{[weak self] in
      if let self{self.delegate?.locationManagerDidChangeAuthorization(self)}
    }
  }
  func startMonitoringSignificantLocationChanges(){
    guard !monitoringSignificantChanges else{return}
    monitoringSignificantChanges=true
    DispatchQueue.main.async{[weak self] in
      guard let self,self.monitoringSignificantChanges else{return}
      self.monitoringSignificantChanges=false
      self.delegate?.locationManager(self,didFailWithError:LocationFailure.unavailable)
    }
  }
  func stopMonitoringSignificantLocationChanges(){monitoringSignificantChanges=false}
  private var wantsLocation = false
  func requestWhenInUseAuthorization() {
    if authorizationStatus == .notDetermined { begin() }
  }
  private func begin() {
    attempt &+= 1
    pendingLocation = self
  }
  func requestLocation() {
    wantsLocation = true
    begin()
  }
  func stopUpdatingLocation() {
    if pendingLocation === self { pendingLocation = nil }
    wantsLocation = false
  }
  fileprivate func reply(_ event: Event) {
    pendingLocation = nil
    let status: CLAuthorizationStatus = event.phase == 9 ? .authorizedWhenInUse : .denied
    let changed = status != authorizationStatus
    authorizationStatus = status
    let deliver = wantsLocation
    wantsLocation = false
    if changed { delegate?.locationManagerDidChangeAuthorization(self) }
    if status == .denied {
      delegate?.locationManager(
        self,
        didFailWithError: event.phase == 10 ? LocationFailure.denied : LocationFailure.unavailable)
    } else if deliver || (pendingLocation === self && wantsLocation) {
      // The delegate can call requestLocation synchronously on authorization.
      // Satisfy it with the same browser permission prompt and position fix.
      if pendingLocation === self {
        pendingLocation = nil
        wantsLocation = false
      }
      let result = CLLocation(latitude: event.x, longitude: event.y, accuracy: event.startX)
      location = result
      delegate?.locationManager(self, didUpdateLocations: [result])
    }
  }
}
private var captureID:UInt64=0
private var pendingCapture:UInt64?
func requestWindowCapture(){
  guard pendingCapture==nil else{return}
  captureID &+= 1
  pendingCapture=captureID
}
func emitDeviceRequest() {
  if let id=pendingCapture {
    PocketElement(.effect,"captureWindow \(id)") { _ in
      if pendingCapture==id {pendingCapture=nil}
    }.emit(0,0xf000_0000_0000_0009)
  }
  guard let manager = pendingLocation else { return }
  PocketElement(.locationRequest, "\(attempt) \(manager.desiredAccuracy)") { e in
    if pendingLocation === manager { manager.reply(e) }
  }.emit(0, 0xf000_0000_0000_0001)
}

enum ColorScheme { case light, dark }
enum ContentSizeCategory:Int,CaseIterable,Comparable {
  case extraSmall,small,medium,large,extraLarge,extraExtraLarge,extraExtraExtraLarge
  case accessibilityMedium,accessibilityLarge,accessibilityExtraLarge
  case accessibilityExtraExtraLarge,accessibilityExtraExtraExtraLarge
  static func < (lhs:Self,rhs:Self)->Bool{lhs.rawValue<rhs.rawValue}
  var isAccessibilityCategory:Bool {self >= .accessibilityMedium}
}
enum UserInterfaceSizeClass: Hashable { case compact, regular }
enum DynamicTypeSize: Int, Comparable, CaseIterable {
  case xSmall, small, medium, large, xLarge, xxLarge, xxxLarge
  case accessibility1, accessibility2, accessibility3, accessibility4, accessibility5
  static func < (lhs: Self, rhs: Self) -> Bool { lhs.rawValue < rhs.rawValue }
  var isAccessibilitySize: Bool { self >= .accessibility1 }
  static func preview(_ value:Int)->Self {
    switch value {case 0:return .small;case 2:return .xxLarge;case 3:return .accessibility2;default:return .large}
  }
  var scale: Double { [0.82,0.88,0.94,1,1.12,1.24,1.35,1.65,1.95,2.35,2.75,3.1][rawValue] }
}
@propertyWrapper struct ScaledMetric<Value:BinaryFloatingPoint> {
  let initial:Value
  init(wrappedValue:Value, relativeTo style:Font.TextStyle = .body) { initial=wrappedValue }
  var wrappedValue: Value { initial * Value(environmentValues.dynamicTypeSize.scale) }
}
extension View {
  func dynamicTypeSize(_ size: DynamicTypeSize) -> some View {
    PocketElement(.effect,"dynamicType \(size.scale)",environment(\.dynamicTypeSize,size))
  }
  func dynamicTypeSize<R:RangeExpression>(_ range:R)->some View where R.Bound==DynamicTypeSize{
    let allowed=DynamicTypeSize.allCases.filter(range.contains)
    return DynamicTypeRange(content:self,lower:allowed.first ?? .xSmall,upper:allowed.last ?? .accessibility5)
  }
}
private struct DynamicTypeRange:Primitive{
  let content:any View
  let lower,upper:DynamicTypeSize
  func emit(_ parent:UInt32,_ key:UInt64){
    let size=min(upper,max(lower,environmentValues.dynamicTypeSize))
    content.dynamicTypeSize(size).emit(parent,key)
  }
}
enum ScenePhase:Hashable {case active, inactive, background}
protocol EnvironmentKey {
  associatedtype Value
  static var defaultValue:Value{get}
}
struct UIMutableTraits {
  var userInterfaceStyle:UIUserInterfaceStyle
  var horizontalSizeClass:UIUserInterfaceSizeClass
  var verticalSizeClass:UIUserInterfaceSizeClass
}
protocol UITraitBridgedEnvironmentKey: EnvironmentKey {
  static func read(from traitCollection:UITraitCollection)->Value
  static func write(to mutableTraits:inout UIMutableTraits,value:Value)
}
enum LayoutDirection { case leftToRight, rightToLeft }
struct EnvironmentValues {
  var redactionReasons:RedactionReasons=[]
  var layoutDirection: LayoutDirection = .leftToRight
  var relativeShape = "12"
  var backgroundPaint = AnyShapeStyle(Color.background)
  var defaultMinListRowHeight:CGFloat=44
  var symbolVariants: SymbolVariants = .none
  private var custom:[ObjectIdentifier:Any]=[:]
  subscript<Key:EnvironmentKey>(_ key:Key.Type)->Key.Value {
    get{
      // Casting a missing dictionary entry directly to an optional Value
      // succeeds as .some(nil) and loses the key's non-nil default.
      guard let stored=custom[ObjectIdentifier(key)] else{
        if let bridged=key as? any UITraitBridgedEnvironmentKey.Type,
           let result=bridged.read(from:.current) as? Key.Value {return result}
        return key.defaultValue
      }
      return stored as? Key.Value ?? key.defaultValue
    }
    set{custom[ObjectIdentifier(key)]=newValue as Any}
  }
  var scenePhase:ScenePhase = .active
  var colorSchemeContrast:ColorSchemeContrast = .standard
  var accessibilityReduceMotion=false
  var accessibilityEnabled=false
  var accessibilityReduceTransparency=false
  var isSearching=false
  var isEnabled=true
  var accessibilityDifferentiateWithoutColor=false
  var accessibilityInvertColors=false
  var openInlineLink:((String)->Void)?
  private var selectedCalendar:Calendar?
  var calendar:Calendar {
    get {selectedCalendar ?? .current}
    set {selectedCalendar=newValue}
  }
  private var selectedTimeZone:TimeZone?
  var timeZone:TimeZone {
    get {selectedTimeZone ?? calendar.timeZone}
    set {selectedTimeZone=newValue}
  }
  var editMode: Binding<EditMode>? = newEditMode()
  var customLocale: Locale?
  var translationScope=""
  var locale: Locale {
    get { customLocale ?? .current }
    set {
      customLocale=newValue
      translationScope=translationPrefix(for:newValue)
    }
  }
  var pickerStyle: PickerStyle = .automatic
  var insideForm = false
  var dismiss = DismissAction(action: nil)
  var colorScheme: ColorScheme = .light
  var dynamicTypeSize: DynamicTypeSize = .large
  var sizeCategory:ContentSizeCategory{
    get{ContentSizeCategory(rawValue:dynamicTypeSize.rawValue) ?? .large}
    set{dynamicTypeSize=DynamicTypeSize(rawValue:newValue.rawValue) ?? .large}
  }
  var horizontalSizeClass: UserInterfaceSizeClass? = .compact
  var verticalSizeClass: UserInterfaceSizeClass? = .regular
  var displayScale: CGFloat = 3
  var pixelLength: CGFloat { 1 / displayScale }
}
var environmentValues = EnvironmentValues()
var previewLowPowerMode=false
var previewNetworkOffline=false
let previewNetworkChanges=PassthroughSubject<Bool,Never>()
var previewTilt=(pitch:0.0,roll:0.0,yaw:0.0,stream:false)
var tiltDidChange:(()->Void)?
var powerModeDidChange: (()->Void)?
var applicationPhaseDidChange: ((ScenePhase)->Void)?
var windowScenePhaseDidChange: ((ScenePhase)->Void)?
private struct EnvironmentOverride<Value>: Primitive {
  let view:any View
  let keyPath:WritableKeyPath<EnvironmentValues,Value>
  let value:Value
  func emit(_ parent:UInt32,_ key:UInt64) {
    let old=environmentValues
    environmentValues[keyPath:keyPath]=value
    defer {environmentValues=old}
    if keyPath == \EnvironmentValues.defaultMinListRowHeight {
      PocketElement(.effect,"listHeight \(environmentValues.defaultMinListRowHeight)",view).emit(parent,path(key,9))
    } else if keyPath == \EnvironmentValues.sizeCategory {
      PocketElement(.effect,"dynamicType \(environmentValues.dynamicTypeSize.scale)",view).emit(parent,path(key,9))
    } else if keyPath == \EnvironmentValues.colorScheme {
      PocketElement(.effect,environmentValues.colorScheme == .dark ? "localScheme dark":"localScheme light",view).emit(parent,path(key,9))
    } else { view.emit(parent,path(key,9)) }
  }
}
extension View {
  func environment<T>(_ key:WritableKeyPath<EnvironmentValues,T>,_ value:T) -> some View{
    EnvironmentOverride(view:self,keyPath:key,value:value)
  }
  func colorScheme(_ scheme:ColorScheme)->some View{
    environment(\.colorScheme,scheme)
  }
}
@propertyWrapper final class Environment<Value>: Slot {
  private let read:()->Value
  private var captured: Value?
  init(_ key: KeyPath<EnvironmentValues, Value>) { read={ environmentValues[keyPath:key] } }
  init(_ type:Value.Type) where Value:AnyObject {
    read={
      guard let value=provided[ObjectIdentifier(type)] as? Value else {fatalError("Missing environment object of type \(type)")}
      return value
    }
  }
  init<T:AnyObject>(_ type:T.Type) where Value==T? {
    read={ provided[ObjectIdentifier(type)] as? T }
  }
  func attach(_ key:UInt64){captured = .some(read())}
  var wrappedValue: Value { captured ?? read() }
}
