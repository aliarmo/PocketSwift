// UIKit adapters used by the WASI target. Native builds see Apple's frameworks.
import WASILibc
import struct FoundationEssentials.URL
enum AccessibilityNotification{
  struct Announcement{
    private let message:String
    init(_ message:String){self.message=message}
    func post(){UIAccessibility.post(notification:.announcement,argument:message)}
  }
}
enum UIAccessibility {
  static var shouldDifferentiateWithoutColor:Bool{environmentValues.accessibilityDifferentiateWithoutColor}
  static var isReduceMotionEnabled:Bool{environmentValues.accessibilityReduceMotion}
  static var isInvertColorsEnabled:Bool{environmentValues.accessibilityInvertColors}
  static var isVoiceOverRunning:Bool{false}
  static var isBoldTextEnabled:Bool{false}
  enum Notification {case announcement, layoutChanged, screenChanged, pageScrolled}
  private static var announcement:String?
  private static var sequence:UInt64=0
  static func post(notification:Notification,argument:Any?){
    if let message=argument as? String {announcement=message}
  }
  static func emitAnnouncement(){
    guard let message=announcement else{return}
    announcement=nil
    sequence &+= 1
    PocketElement(.effect,"announcement \(sequence) "+message).emit(0,0xf000_0000_0000_0004)
  }
}
extension CGRect {
  static let zero = CGRect(origin: .zero, size: .zero)
}

enum UIDeviceOrientation: Int {
  case unknown, portrait, portraitUpsideDown, landscapeLeft, landscapeRight, faceUp, faceDown
  var isPortrait: Bool { self == .portrait || self == .portraitUpsideDown }
  var isLandscape: Bool { self == .landscapeLeft || self == .landscapeRight }
  var isValidInterfaceOrientation: Bool { isPortrait || isLandscape }
}
enum UIUserInterfaceIdiom: Int {
  case unspecified = -1
  case phone, pad, tv, carPlay, mac, vision
}
enum UIUserInterfaceSizeClass: Int { case unspecified, compact, regular }

final class UIDevice {
  static let current = UIDevice()
  var systemName: String { "iOS" }
  var model:String {userInterfaceIdiom == .pad ? "iPad" : "iPhone"}
  var localizedModel:String {model}
  fileprivate(set) var orientation: UIDeviceOrientation = .portrait
  fileprivate(set) var userInterfaceIdiom: UIUserInterfaceIdiom = .phone
}
enum UIUserInterfaceStyle:Int {case unspecified,light,dark}
enum UIAccessibilityContrast:Int {case unspecified = -1,normal,high}
enum ColorSchemeContrast:Hashable {case standard,increased}
enum UIUserInterfaceLevel:Int {case unspecified = -1,base,elevated}
struct UITraitCollection {
  static var current: Self { Self() }
  let userInterfaceStyle:UIUserInterfaceStyle
  let accessibilityContrast:UIAccessibilityContrast
  let userInterfaceLevel:UIUserInterfaceLevel
  init(userInterfaceStyle:UIUserInterfaceStyle = .unspecified,accessibilityContrast:UIAccessibilityContrast = .unspecified,
       userInterfaceLevel:UIUserInterfaceLevel = .base){
    self.accessibilityContrast=accessibilityContrast == .unspecified ?
      (environmentValues.colorSchemeContrast == .increased ? .high:.normal):accessibilityContrast
    self.userInterfaceLevel=userInterfaceLevel
    self.userInterfaceStyle=userInterfaceStyle == .unspecified ?
      (environmentValues.colorScheme == .dark ? .dark:.light):userInterfaceStyle
  }
  let userInterfaceIdiom = UIDevice.current.userInterfaceIdiom
  let displayScale = environmentValues.displayScale
  let horizontalSizeClass: UIUserInterfaceSizeClass =
    environmentValues.horizontalSizeClass == .compact ? .compact : .regular
  let verticalSizeClass: UIUserInterfaceSizeClass =
    environmentValues.verticalSizeClass == .compact ? .compact : .regular
}
protocol UICoordinateSpace:AnyObject {
  var bounds:CGRect{get}
  var screenOrigin:CGPoint{get}
}
extension UICoordinateSpace {
  func convert(_ rect:CGRect,to other:any UICoordinateSpace)->CGRect{
    let a=screenOrigin,b=other.screenOrigin
    return CGRect(x:rect.minX+a.x-b.x,y:rect.minY+a.y-b.y,width:rect.width,height:rect.height)
  }
}
final class UIScreen:UICoordinateSpace {
  var screenOrigin:CGPoint{.zero}
  var coordinateSpace:any UICoordinateSpace{self}
  static let main = UIScreen()
  private(set) var bounds: CGRect = .zero
  var scale: CGFloat { environmentValues.displayScale }
  var nativeScale: CGFloat { scale }
  var nativeBounds: CGRect {
    CGRect(
      x: 0, y: 0,
      width: min(bounds.width, bounds.height) * scale,
      height: max(bounds.width, bounds.height) * scale)
  }
  var traitCollection: UITraitCollection { .current }
  func update(_ bounds: CGRect, scale: Double, tablet: Bool, orientation: Int, compact: Int32) {
    self.bounds = bounds
    UIDevice.current.userInterfaceIdiom = tablet ? .pad : .phone
    UIDevice.current.orientation = UIDeviceOrientation(rawValue: orientation) ?? .unknown
    environmentValues.displayScale = scale.isFinite && scale > 0 ? scale : 1
    environmentValues.horizontalSizeClass = (compact & 1) != 0 ? .compact : .regular
    environmentValues.verticalSizeClass = (compact & 2) != 0 ? .compact : .regular
  }
}

struct UIColor:Hashable {
  func isEqual(_ other:Any?)->Bool{(other as? UIColor)==self}
  static func ==(a:UIColor,b:UIColor)->Bool{
    guard a.patternName==b.patternName else{return false}
    if !a.isDynamic && !b.isDynamic{return a.components==b.components}
    for style in [UIUserInterfaceStyle.light,.dark]{
      let traits=UITraitCollection(userInterfaceStyle:style)
      if a.resolvedColor(with:traits).components != b.resolvedColor(with:traits).components{return false}
    }
    return true
  }
  func hash(into hasher:inout Hasher){
    hasher.combine(patternName)
    for style in [UIUserInterfaceStyle.light,.dark]{
      let c=resolvedColor(with:UITraitCollection(userInterfaceStyle:style)).components
      hasher.combine(c.0);hasher.combine(c.1);hasher.combine(c.2);hasher.combine(c.3)
    }
  }
  private(set) var patternName:String?
  init(patternImage:UIImage){
    self.init(white:0,alpha:0)
    patternName=patternImage.assetName
  }
  static let brown=UIColor(red:0.6,green:0.4,blue:0.2,alpha:1)
  static var systemBrown:UIColor{UIColor(.brown)}
  init?(named name:String) {
    guard Color.catalog[name] != nil else {return nil}
    self.init(Color(name))
  }
  init(){self.init(white:0,alpha:0)}
  init(displayP3Red red:CGFloat,green:CGFloat,blue:CGFloat,alpha:CGFloat){
    func linear(_ x:Double)->Double{x<=0.04045 ? x/12.92 : pow((x+0.055)/1.055,2.4)}
    func encoded(_ x:Double)->Double{x<=0.0031308 ? max(0,x)*12.92 : 1.055*pow(min(1,x),1/2.4)-0.055}
    let r=linear(red),g=linear(green),b=linear(blue)
    self.init(red:encoded(1.22494*r-0.22494*g),green:encoded(-0.042057*r+1.042057*g),
      blue:encoded(-0.019638*r-0.078636*g+1.098274*b),alpha:alpha)
  }
  init(_ color:Color) {
    let light=color.rgba(for:.light),dark=color.rgba(for:.dark)
    if light==dark {self.init(bits:light)}
    else {self.init{Self(bits:$0.userInterfaceStyle == .dark ? dark:light)}}
  }
  private init(bits:UInt32){
    func part(_ offset:Int)->Double{Double((bits >> offset)&255)/255}
    self.init(red:part(24),green:part(16),blue:part(8),alpha:part(0))
  }
  @discardableResult
  func getRed(_ r:UnsafeMutablePointer<CGFloat>?,green g:UnsafeMutablePointer<CGFloat>?,
              blue b:UnsafeMutablePointer<CGFloat>?,alpha a:UnsafeMutablePointer<CGFloat>?) -> Bool {
    r?.pointee=red;g?.pointee=green;b?.pointee=blue;a?.pointee=alpha
    return true
  }
  static let tertiaryLabel=UIColor{ .init(white:$0.userInterfaceStyle == .dark ? 0.92:0.24,alpha:0.3) }
  static let secondarySystemFill=UIColor{ .init(white:0.46,alpha:$0.userInterfaceStyle == .dark ? 0.32:0.16) }
  static let separator=UIColor{ .init(white:$0.userInterfaceStyle == .dark ? 0.33:0.24,alpha:0.34) }
  static let opaqueSeparator=UIColor{.init(white:$0.userInterfaceStyle == .dark ? 0.22:0.78,alpha:1)}
  // Dynamic provider colors can be stored in a static theme. Resolve
  // against the current appearance when reading the component values.
  private var dynamicProvider:((UITraitCollection)->UIColor)?
  private var components:(CGFloat,CGFloat,CGFloat,CGFloat)
  var isDynamic:Bool{dynamicProvider != nil}
  func resolvedColor(with traits:UITraitCollection)->UIColor{
    var result=self
    for _ in 0..<8{
      guard let provider=result.dynamicProvider else{break}
      result=provider(traits)
    }
    return result
  }
  init(dynamicProvider:@escaping (UITraitCollection)->UIColor){
    self.init()
    self.dynamicProvider=dynamicProvider
  }
  var red:CGFloat{get{dynamicProvider==nil ? components.0:resolvedColor(with:.current).components.0} set{components.0=newValue}}
  var green:CGFloat{get{dynamicProvider==nil ? components.1:resolvedColor(with:.current).components.1} set{components.1=newValue}}
  var blue:CGFloat{get{dynamicProvider==nil ? components.2:resolvedColor(with:.current).components.2} set{components.2=newValue}}
  var alpha:CGFloat{get{dynamicProvider==nil ? components.3:resolvedColor(with:.current).components.3} set{components.3=newValue}}
  init(red: CGFloat, green: CGFloat, blue: CGFloat, alpha: CGFloat) {
    components=(red,green,blue,alpha)
  }
  init(white: CGFloat, alpha: CGFloat) {
    self.init(red: white, green: white, blue: white, alpha: alpha)
  }
  init(hue: CGFloat, saturation: CGFloat, brightness: CGFloat, alpha: CGFloat) {
    func channel(_ offset: CGFloat) -> CGFloat {
      let k = (offset + hue * 6).truncatingRemainder(dividingBy: 6)
      return brightness * (1 - saturation * max(0, min(k, 4 - k, 1)))
    }
    self.init(red: channel(5), green: channel(3), blue: channel(1), alpha: alpha)
  }
  var values: String { "\(red) \(green) \(blue) \(alpha)" }
  static let white = UIColor(white: 1, alpha: 1)
  static let black = UIColor(white: 0, alpha: 1)
  static let clear = UIColor(white: 0, alpha: 0)
  static var label: Self { .init(Color.primary) }
  static var secondaryLabel: Self { .init(Color.secondary) }
  static let systemBackground=UIColor{ $0.userInterfaceStyle == .dark ? .black : .white }
  static var secondarySystemBackground: Self {systemGray6}
  static let tertiarySystemBackground=UIColor{ $0.userInterfaceStyle == .dark ? .init(white:0.17,alpha:1) : .white }
  static var tertiarySystemGroupedBackground: Self {systemGray6}
  static let gray = UIColor(white: 0.55, alpha: 1)
  static var systemGray: Self { .gray }
  static let systemGroupedBackground=UIColor{ $0.userInterfaceStyle == .dark ? .black : .init(red:0.95,green:0.95,blue:0.97,alpha:1) }
  static let secondarySystemGroupedBackground=UIColor{ $0.userInterfaceStyle == .dark ? .init(white:0.11,alpha:1) : .white }
  static var tertiarySystemFill: Self { .init(white:0.46,alpha:0.12) }
  static let systemFill=UIColor{ .init(white:0.46,alpha:$0.userInterfaceStyle == .dark ? 0.36:0.20) }
  static let quaternarySystemFill=UIColor{ .init(white:0.46,alpha:$0.userInterfaceStyle == .dark ? 0.18:0.08) }
  static let systemGray2=UIColor{ .init(white: $0.userInterfaceStyle == .dark ? 0.39 : 0.68, alpha: 1) }
  static let systemGray3=UIColor{ .init(white: $0.userInterfaceStyle == .dark ? 0.28 : 0.78, alpha: 1) }
  static let systemGray4=UIColor{ .init(white: $0.userInterfaceStyle == .dark ? 0.23 : 0.82, alpha: 1) }
  static let systemGray5=UIColor{ .init(white: $0.userInterfaceStyle == .dark ? 0.17 : 0.90, alpha: 1) }
  static let systemGray6=UIColor{ .init(white: $0.userInterfaceStyle == .dark ? 0.11 : 0.95, alpha: 1) }
  static let systemBlue = UIColor(red: 0, green: 0.48, blue: 1, alpha: 1)
  static var tintColor:UIColor{.systemBlue}
  static let systemOrange = UIColor(red: 1, green: 0.58, blue: 0, alpha: 1)
  static let systemRed = UIColor(red: 1, green: 0.23, blue: 0.19, alpha: 1)
  static let systemGreen = UIColor(red: 0.2, green: 0.78, blue: 0.35, alpha: 1)
  static let systemTeal = UIColor(red: 0.19, green: 0.69, blue: 0.78, alpha: 1)
  static let systemPurple = UIColor(red: 0.69, green: 0.32, blue: 0.87, alpha: 1)
  static let systemYellow = UIColor(red: 1, green: 0.8, blue: 0, alpha: 1)
  static let systemPink = UIColor(red: 1, green: 0.18, blue: 0.33, alpha: 1)
  static var systemCyan:UIColor { UIColor(.cyan) }
  static var systemMint:UIColor { UIColor(.mint) }
  static var systemIndigo:UIColor { UIColor(.indigo) }
  static let red = UIColor(red: 1, green: 0, blue: 0, alpha: 1)
  static let green = UIColor(red: 0, green: 1, blue: 0, alpha: 1)
  static let blue = UIColor(red: 0, green: 0, blue: 1, alpha: 1)
  static let yellow = UIColor(red: 1, green: 1, blue: 0, alpha: 1)
  static let cyan = UIColor(red: 0, green: 1, blue: 1, alpha: 1)
  static let magenta = UIColor(red: 1, green: 0, blue: 1, alpha: 1)
  static let orange = systemOrange
  static let purple = systemPurple
  func withAlphaComponent(_ value: CGFloat) -> UIColor {
    if isDynamic{return UIColor{self.resolvedColor(with:$0).withAlphaComponent(value)}}
    return UIColor(red: red, green: green, blue: blue, alpha: value)
  }
}
struct UIFontDescriptor {
  struct SymbolicTraits:OptionSet{
    let rawValue:UInt32
    static let traitItalic=Self(rawValue:1)
    static let traitBold=Self(rawValue:2)
    static let traitMonoSpace=Self(rawValue:1<<10)
  }
  var italic=false
  var weight:Font.Weight
  var design:Font.Design
  var size:CGFloat
  var symbolicTraits:SymbolicTraits{
    var result=SymbolicTraits()
    if italic{result.insert(.traitItalic)}
    if [.bold,.heavy,.black].contains(weight){result.insert(.traitBold)}
    if design == .monospaced{result.insert(.traitMonoSpace)}
    return result
  }
  func withDesign(_ design:Font.Design)->Self?{
    var copy=self;copy.design=design
    return copy
  }
  func withSymbolicTraits(_ traits:SymbolicTraits)->Self?{
    var copy=self
    copy.italic=traits.contains(.traitItalic)
    if traits.contains(.traitBold) {copy.weight = .bold}
    else if symbolicTraits.contains(.traitBold){copy.weight = .regular}
    if traits.contains(.traitMonoSpace){copy.design = .monospaced}
    return copy
  }
}
final class UINavigationBarAppearance{
  var backgroundColor:UIColor?
  var shadowColor:UIColor?
  var titleTextAttributes:[UINavigationBar.Key:Any]=[:]
  var largeTitleTextAttributes:[UINavigationBar.Key:Any]=[:]
  func configureWithOpaqueBackground(){backgroundColor = .systemBackground}
  func configureWithDefaultBackground(){backgroundColor=nil}
  func configureWithTransparentBackground(){backgroundColor = .clear;shadowColor = .clear}
}
final class UINavigationBar {
  var frame:CGRect{CGRect(x:0,y:0,width:UIScreen.main.bounds.width,height:44)}
  enum Key {case font,foregroundColor}
  private static let shared=UINavigationBar()
  static func appearance()->UINavigationBar{shared}
  var standardAppearance=UINavigationBarAppearance()
  var scrollEdgeAppearance:UINavigationBarAppearance?
  var largeTitleTextAttributes:[Key:Any]?
  var titleTextAttributes:[Key:Any]?
  func attributes(_ large:Bool)->[Key:Any]{
    let appearance=large ? (scrollEdgeAppearance ?? standardAppearance):standardAppearance
    return large ? (largeTitleTextAttributes ?? appearance.largeTitleTextAttributes)
      : (titleTextAttributes ?? appearance.titleTextAttributes)
  }
  func titleInk(_ content:PocketElement,large:Bool)->PocketElement{
    guard let ink=attributes(large)[.foregroundColor] as? UIColor else{return content}
    return content.foregroundColor(Color(ink))
  }
  func titleFont(_ large:Bool)->Font{
    guard let font=attributes(large)[.font] as? UIFont else{return large ? .largeTitle.bold():.headline}
    return .system(size:font.pointSize,weight:font.weight,design:font.design)
  }
}
struct UIFontMetrics {
  static let `default`=UIFontMetrics(forTextStyle:.body)
  let textStyle:UIFont.TextStyle
  init(forTextStyle textStyle:UIFont.TextStyle){self.textStyle=textStyle}
  func scaledValue(for value:CGFloat)->CGFloat{
    value*CGFloat(environmentValues.dynamicTypeSize.scale)
  }
  func scaledFont(for font:UIFont)->UIFont{font.withSize(scaledValue(for:font.pointSize))}
  func scaledFont(for font:UIFont,maximumPointSize:CGFloat)->UIFont{
    font.withSize(min(maximumPointSize,scaledValue(for:font.pointSize)))
  }
}
struct UIFont:Equatable {
  typealias TextStyle=Font.TextStyle
  var design:Font.Design = .default
  var italic=false
  var fontDescriptor:UIFontDescriptor {UIFontDescriptor(italic:italic,weight:weight,design:mono ? .monospaced:design,size:pointSize)}
  var lineHeight:CGFloat{ceil(pointSize*1.2)}
  var ascender:CGFloat{pointSize*0.93}
  var descender:CGFloat{pointSize*(-0.24)}
  var xHeight:CGFloat{pointSize*0.52}
  func withSize(_ size:CGFloat)->Self{Self(descriptor:fontDescriptor,size:size)}
  static func italicSystemFont(ofSize size:CGFloat)->Self{Self(italic:true,pointSize:size,weight:.regular)}
  static func preferredFont(forTextStyle style:TextStyle)->Self{
    let points:[TextStyle:CGFloat]=[.extraLargeTitle:36,.extraLargeTitle2:28,.largeTitle:34,.title:28,.title2:22,.title3:20,.body:17,.headline:17,.callout:16,.subheadline:15,.footnote:13,.caption:12,.caption2:11]
    return .systemFont(ofSize:points[style] ?? 17,weight:style == .headline ? .semibold:.regular)
  }
  var capHeight:CGFloat {pointSize*0.72}
  typealias Weight = Font.Weight
  let pointSize: CGFloat
  let weight: Weight
  var mono = false
  static func systemFont(ofSize size: CGFloat, weight: Weight = .regular) -> Self {
    Self(pointSize: size, weight: weight)
  }
  static func boldSystemFont(ofSize size: CGFloat) -> Self {
    .systemFont(ofSize: size, weight: .bold)
  }
  static func monospacedSystemFont(ofSize size: CGFloat, weight: Weight) -> Self {
    Self(pointSize: size, weight: weight, mono: true)
  }
}
extension UIFont {
  init?(name:String,size:CGFloat){
    guard !name.isEmpty,size>0,size.isFinite else{return nil}
    let face=name.lowercased()
    let weight:Weight=face.contains("bold") ? .bold : face.contains("light") ? .light : .regular
    self=face.contains("mono") ? .monospacedSystemFont(ofSize:size,weight:weight):.systemFont(ofSize:size,weight:weight)
  }
  init(descriptor:UIFontDescriptor,size:CGFloat){
    self.init(design:descriptor.design,italic:descriptor.italic,pointSize:size==0 ? descriptor.size:size,weight:descriptor.weight,mono:descriptor.design == .monospaced)
  }
}
class CALayer {
  required init(){}
  var frame=CGRect.zero
  var isHidden=false
  var backgroundColor:CGColor?
  var contentsScale:CGFloat=1
  var sublayers:[CALayer]?
  private(set) weak var superlayer:CALayer?
  func addSublayer(_ layer:CALayer){
    guard layer !== self else{return}
    layer.removeFromSuperlayer()
    layer.superlayer=self
    if sublayers==nil{sublayers=[]}
    sublayers?.append(layer)
  }
  func removeFromSuperlayer(){superlayer?.sublayers?.removeAll{$0===self};superlayer=nil}
  var cornerRadius: CGFloat = 0
  var masksToBounds = false
}
typealias CGColor=UIColor
extension UIColor{var cgColor:CGColor{self}}
enum NSTextAlignment: String { case left, center, right, natural, justified }
struct UILayoutPriority: RawRepresentable, ExpressibleByFloatLiteral, ExpressibleByIntegerLiteral {
  let rawValue: Float
  init(rawValue: Float) { self.rawValue = rawValue }
  init(floatLiteral value: Double) { rawValue = Float(value) }
  init(integerLiteral value: Int) { rawValue = Float(value) }
  static let required: Self = 1000
  static let defaultHigh: Self = 750
  static let defaultLow: Self = 250
}
final class NSLayoutConstraint {
  enum Axis { case horizontal,vertical }
  let first: NSLayoutAnchor, second: NSLayoutAnchor?
  let multiplier: CGFloat
  let relation: Int
  var constant: CGFloat
  var priority: UILayoutPriority = .required
  var isActive = false {
    didSet {
      if isActive && !oldValue {
        first.owner?.constraints.append(self)
      } else if !isActive {
        first.owner?.constraints.removeAll { $0 === self }
      }
    }
  }
  init(
    _ first: NSLayoutAnchor, _ second: NSLayoutAnchor?, _ multiplier: CGFloat, _ constant: CGFloat,
    _ relation: Int
  ) {
    self.first = first
    self.second = second
    self.multiplier = multiplier
    self.constant = constant
    self.relation = relation
  }
  static func activate(_ list: [NSLayoutConstraint]) { for c in list { c.isActive = true } }
  static func deactivate(_ list: [NSLayoutConstraint]) { for c in list { c.isActive = false } }
}

class NSLayoutAnchor {
  weak var owner: UIView?
  let code: Int
  init(_ owner: UIView, _ code: Int) {
    self.owner = owner
    self.code = code
  }
  func constraint(equalTo other: NSLayoutAnchor, multiplier: CGFloat = 1, constant: CGFloat = 0)
    -> NSLayoutConstraint
  {
    NSLayoutConstraint(self, other, multiplier, constant, 0)
  }
  func constraint(
    lessThanOrEqualTo other: NSLayoutAnchor, multiplier: CGFloat = 1, constant: CGFloat = 0
  ) -> NSLayoutConstraint {
    NSLayoutConstraint(self, other, multiplier, constant, -1)
  }
  func constraint(
    greaterThanOrEqualTo other: NSLayoutAnchor, multiplier: CGFloat = 1, constant: CGFloat = 0
  ) -> NSLayoutConstraint {
    NSLayoutConstraint(self, other, multiplier, constant, 1)
  }
  func constraint(equalToConstant value: CGFloat) -> NSLayoutConstraint {
    NSLayoutConstraint(self, nil, 0, value, 0)
  }
  func constraint(lessThanOrEqualToConstant value: CGFloat) -> NSLayoutConstraint {
    NSLayoutConstraint(self, nil, 0, value, -1)
  }
  func constraint(greaterThanOrEqualToConstant value: CGFloat) -> NSLayoutConstraint {
    NSLayoutConstraint(self, nil, 0, value, 1)
  }
}
typealias NSLayoutXAxisAnchor = NSLayoutAnchor
typealias NSLayoutYAxisAnchor = NSLayoutAnchor
typealias NSLayoutDimension = NSLayoutAnchor

struct UIEdgeInsets: Equatable {
  var top, left, bottom, right: CGFloat
  static let zero = Self(top: 0, left: 0, bottom: 0, right: 0)
}
class UIResponder:NSObject {
  var next:UIResponder?{nil}
}
struct UIKeyboardLayoutGuide {
  let topAnchor:NSLayoutAnchor
}
enum UISemanticContentAttribute {case unspecified,playback,spatial,forceLeftToRight,forceRightToLeft}
// A control in a separately compiled framework may subclass a UIKit
// class without overriding a method in the precompiled module. Resolve
// its renderer through a protocol witness across that module boundary.
protocol UIKitControlRenderer:AnyObject{
  func controlPreview()->PocketElement
}
class UIView:UIResponder,UICoordinateSpace {
  enum ContentMode {case scaleToFill,scaleAspectFit,scaleAspectFill,center,redraw}
  var contentMode:ContentMode = .scaleToFill
  var autoresizesSubviews=true
  var semanticContentAttribute=UISemanticContentAttribute.unspecified
  var isOpaque = true
  var center:CGPoint{
    get{CGPoint(x:frame.midX,y:frame.midY)}
    set{frame.origin=CGPoint(x:newValue.x-frame.width/2,y:newValue.y-frame.height/2)}
  }
  private var needsLayout=false
  func didMoveToWindow(){}
  func traitCollectionDidChange(_ previousTraitCollection:UITraitCollection?){}
  var isUserInteractionEnabled=true
  var isAccessibilityElement=false
  var accessibilityHint:String?
  var intrinsicContentSize:CGSize{CGSize(width:-1,height:-1)}
  static var noIntrinsicMetric:CGFloat{-1}
  func invalidateIntrinsicContentSize(){setNeedsLayout()}
  private var compression:[NSLayoutConstraint.Axis:UILayoutPriority]=[:]
  func setContentCompressionResistancePriority(_ priority:UILayoutPriority,for axis:NSLayoutConstraint.Axis){
    compression[axis]=priority
    setNeedsLayout()
  }
  func contentCompressionResistancePriority(for axis:NSLayoutConstraint.Axis)->UILayoutPriority{
    compression[axis] ?? .defaultHigh
  }
  func setNeedsLayout(){needsLayout=true}
  func layoutSubviews(){}
  func layoutIfNeeded(){
    if needsLayout{needsLayout=false;layoutSubviews()}
  }
  func sizeThatFits(_ size:CGSize)->CGSize{frame.size}
  func sizeToFit(){frame.size=sizeThatFits(superview?.bounds.size ?? UIScreen.main.bounds.size)}
  struct AutoresizingMask: OptionSet {
    let rawValue: Int
    static let flexibleLeftMargin=Self(rawValue:1), flexibleWidth=Self(rawValue:2)
    static let flexibleRightMargin=Self(rawValue:4), flexibleTopMargin=Self(rawValue:8)
    static let flexibleHeight=Self(rawValue:16), flexibleBottomMargin=Self(rawValue:32)
  }
  var autoresizingMask: AutoresizingMask = []
  private(set) static var areAnimationsEnabled = true
  static func setAnimationsEnabled(_ enabled: Bool) { areAnimationsEnabled = enabled }
  static func animate(withDuration duration:Double,animations:()->Void,completion:((Bool)->Void)?=nil){
    let delay=areAnimationsEnabled ? max(0,duration):0
    withAnimation(delay>0 ? .easeInOut(duration:delay) : nil,animations)
    if let completion {
      if delay==0{completion(true)}
      else{DispatchQueue.main.asyncAfter(deadline:.now()+delay){completion(true)}}
    }
  }
  func addConstraints(_ list:[NSLayoutConstraint]){NSLayoutConstraint.activate(list)}
  func removeConstraints(_ list:[NSLayoutConstraint]){NSLayoutConstraint.deactivate(list)}
  var frame: CGRect
  var traitCollection: UITraitCollection { .current }
  var bounds: CGRect { CGRect(origin: .zero, size: frame.size) }
  var backgroundColor: UIColor?
  var alpha: CGFloat = 1
  var isHidden = false
  var clipsToBounds = false
  var accessibilityLabel: String?
  var accessibilityIdentifier:String?
  var translatesAutoresizingMaskIntoConstraints = true
  class var layerClass:AnyClass { CALayer.self }
  private(set) lazy var layer:CALayer = (type(of:self).layerClass as? CALayer.Type ?? CALayer.self).init()
  var previewTaps:[(CGPoint)->Void]=[]
  fileprivate var constraints = [NSLayoutConstraint]()
  private(set) weak var superview: UIView?
  weak var owningController:UIViewController?
  override var next:UIResponder?{owningController ?? superview}
  var safeAreaInsets:UIEdgeInsets{owningController?.additionalSafeAreaInsets ?? .zero}
  var keyboardLayoutGuide:UIKeyboardLayoutGuide{UIKeyboardLayoutGuide(topAnchor:bottomAnchor)}
  var screenOrigin:CGPoint {
    let parent=superview?.screenOrigin ?? .zero
    return CGPoint(x:parent.x+frame.minX,y:parent.y+frame.minY)
  }
  private(set) var subviews = [UIView]()
  var leadingAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 0) }
  var trailingAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 1) }
  var leftAnchor: NSLayoutAnchor { leadingAnchor }
  var rightAnchor: NSLayoutAnchor { trailingAnchor }
  var topAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 2) }
  var bottomAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 3) }
  var centerXAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 4) }
  var centerYAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 5) }
  var widthAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 6) }
  var heightAnchor: NSLayoutAnchor { NSLayoutAnchor(self, 7) }
  var safeAreaLayoutGuide: UIView { self }
  init(frame: CGRect = .zero) { self.frame = frame }
  // UIKit supplies init() to subclasses that override init(frame:) without
  // repeating its default argument. Keep super.init() on the designated path.
  @_disfavoredOverload convenience init(autoFrame:Void=()){self.init(frame:.zero)}
  func removeFromSuperview() {
    superview?.subviews.removeAll { $0 === self }
    superview = nil
  }
  func addSubview(_ view: UIView) {
    insertSubview(view,at:subviews.count)
  }
  func insertSubview(_ view:UIView,at index:Int){
    guard view !== self else{return}
    view.removeFromSuperview()
    view.superview=self
    subviews.insert(view,at:max(0,min(subviews.count,index)))
  }
  func content() -> PocketElement? { nil }
  func preview() -> PocketElement {
    if let control=self as? any UIKitControlRenderer{return control.controlPreview()}
    var views = [UIView]()
    var indices = [ObjectIdentifier: Int]()
    func visit(_ view: UIView) {
      view.layoutIfNeeded()
      let key = ObjectIdentifier(view)
      if indices[key] != nil { return }
      indices[key] = views.count
      views.append(view)
      for child in view.subviews { visit(child) }
    }
    visit(self)
    var records = [String]()
    var layers = [any View]()
    for (id, v) in views.enumerated() {
      let frame = v.frame
      let parent = v.superview.flatMap { indices[ObjectIdentifier($0)] } ?? 0
      let style =
        "\((v.backgroundColor ?? .clear).values) \(v.layer.cornerRadius) \(v.isHidden ? 0:v.alpha) \(v.clipsToBounds || v.layer.masksToBounds ? 1:0)"
      let label=(v as? UILabel) ?? (v as? UIButton)?.titleLabel
      let font = label?.font ?? UIFont.systemFont(ofSize: 17)
      let ink = label?.textColor ?? .label
      let align = (v as? UILabel)?.textAlignment.rawValue ?? "natural"
      let type =
        "\(font.pointSize) \(font.weight.rawValue) \(font.mono ? 1:0) \(ink.values) \(align)"
      let geometry = "\(frame.minX) \(frame.minY) \(frame.width) \(frame.height) \(parent)"
      let effect = ((v as? UIVisualEffectView)?.effect as? UIBlurEffect)?.style.rawValue ?? ""
      layers.append(
        PocketElement(
          .uiLayer, "\(style) \(type) \(geometry) \(effect)\0" + (v.accessibilityLabel ?? ""),
          (v as? any UIKitControlRenderer)?.controlPreview() ?? v.content()))
      for c in v.constraints where c.isActive {
        let other = c.second?.owner.flatMap { indices[ObjectIdentifier($0)] }
        if c.second != nil && other == nil { continue }
        records.append(
          "\(id) \(c.first.code) \(other ?? 0) \(c.second?.code ?? 8) \(c.multiplier) \(c.constant) \(c.priority.rawValue) \(c.relation)"
        )
      }
    }
    let host=PocketElement(.uiHost, records.joined(separator: " "), Group(layers))
    guard !previewTaps.isEmpty else{return host}
    return host.gesture(SpatialTapGesture().onEnded{ [weak self] event in
      self?.previewTaps.forEach{$0(event.location)}
    })
  }
}
class UITabBar: UIView {
  private static let proxy = UITabBar()
  static func appearance() -> UITabBar { proxy }
  var backgroundImage: UIImage?
}
class UIVisualEffect {}
class UIBlurEffect: UIVisualEffect {
  enum Style: String {
    case extraLight, light, dark, regular, prominent
    case systemUltraThinMaterial, systemThinMaterial, systemMaterial, systemThickMaterial, systemChromeMaterial
  }
  let style: Style
  init(style: Style) { self.style = style }
}
class UIVisualEffectView: UIView {
  var effect: UIVisualEffect?
  convenience init(effect: UIVisualEffect?) {
    self.init(frame: .zero)
    self.effect = effect
  }
}
class UIStackView:UIView {
  enum Alignment {case fill,center,leading,trailing,top,bottom,firstBaseline,lastBaseline}
  enum Distribution {case fill,fillEqually,fillProportionally,equalSpacing,equalCentering}
  var axis:NSLayoutConstraint.Axis = .horizontal
  var alignment:Alignment = .fill
  var distribution:Distribution = .fill
  var spacing:CGFloat=0
  private var arranged=[UIView]()
  var arrangedSubviews:[UIView]{arranged.filter{$0.superview===self}}
  override init(frame:CGRect = .zero){super.init(frame:frame)}
  init(arrangedSubviews:[UIView]){
    super.init(frame:.zero)
    for view in arrangedSubviews{addArrangedSubview(view)}
  }
  func addArrangedSubview(_ view:UIView){insertArrangedSubview(view,at:arrangedSubviews.count)}
  func insertArrangedSubview(_ view:UIView,at index:Int){
    arranged=arrangedSubviews.filter{$0 !== view}
    if view.superview !== self{addSubview(view)}
    arranged.insert(view,at:max(0,min(index,arranged.count)))
  }
  func removeArrangedSubview(_ view:UIView){arranged.removeAll{$0===view}}
  override func preview()->PocketElement{
    let vertical=axis == .vertical
    let children=arrangedSubviews.filter{!$0.isHidden}
    var items=[any View]()
    for child in children{
      if !items.isEmpty && (distribution == .equalSpacing || distribution == .equalCentering){
        items.append(Spacer(minLength:0))
      }
      var view=child.content() ?? child.preview()
      if let label=child as? UILabel {
        view=view.foregroundColor(Color(label.textColor)).font(.system(size:label.font.pointSize,weight:label.font.weight))
      }
      if distribution == .fillEqually {
        view=vertical ? view.frame(maxHeight:.infinity):view.frame(maxWidth:.infinity)
      }
      items.append(view)
    }
    let group=Group(items)
    if vertical{
      let align=alignment == .leading ? "leading":alignment == .trailing ? "trailing":"center"
      return PocketElement(.v,align+" "+String(spacing),group)
    }
    let align=alignment == .top ? "top":alignment == .bottom ? "bottom":"center"
    return PocketElement(.h,String(spacing)+" "+align,group)
  }
}
class UIProgressView:UIView {
  enum Style {case `default`,bar}
  var progressViewStyle:Style = .default
  var progress:Float=0
  var progressTintColor:UIColor?
  override init(frame:CGRect = .zero){
    super.init(frame:frame.height==0 ? CGRect(x:frame.origin.x,y:frame.origin.y,width:frame.width,height:4):frame)
  }
  convenience init(progressViewStyle:Style){self.init();self.progressViewStyle=progressViewStyle}
  func setProgress(_ value:Float,animated:Bool){
    if animated{UIView.animate(withDuration:0.2){self.progress=value}}
    else{progress=value}
  }
  override func preview()->PocketElement{
    let bar=ProgressView(value:min(1,max(0,progress)))
    return progressTintColor.map{bar.tint(Color($0))} ?? bar
  }
  override func content()->PocketElement?{preview()}
}
class UIActivityIndicatorView:UIView {
  enum Style {case medium,large,white,whiteLarge,gray}
  var style:Style = .medium
  var color:UIColor?
  var tintColor:UIColor?{get{color}set{color=newValue}}
  var hidesWhenStopped=true
  private(set) var isAnimating=false
  override init(frame:CGRect = .zero){super.init(frame:frame)}
  init(style:Style){self.style=style;super.init(frame:.zero)}
  func startAnimating(){isAnimating=true;isHidden=false}
  func stopAnimating(){isAnimating=false;if hidesWhenStopped{isHidden=true}}
  override func preview()->PocketElement{
    let large=style == .large || style == .whiteLarge
    var indicator=PocketElement(.spinner,isAnimating ? "":"idle")
    if let color{indicator=indicator.tint(Color(color))}
    else if style == .white || style == .whiteLarge{indicator=indicator.tint(.white)}
    if large{indicator=indicator.scaleEffect(1.75)}
    let side:CGFloat=large ? 37:20
    return indicator.opacity(isHidden || (!isAnimating && hidesWhenStopped) ? 0:1)
      .frame(width:side,height:side)
  }
}
class UILabel: UIView {
  var text: String?
  var font = UIFont.systemFont(ofSize: 17)
  var textColor = UIColor.label
  var textAlignment: NSTextAlignment = .natural
  var numberOfLines = 1
  override func content() -> PocketElement? { Text(text ?? "") }
}
struct UIAction {
  var title: String
  let handler: (UIAction) -> Void
  init(title: String = "", handler: @escaping (UIAction) -> Void) {
    self.title = title
    self.handler = handler
  }
}
struct NSDirectionalEdgeInsets:Equatable{
  var top,leading,bottom,trailing:CGFloat
  static let zero=Self(top:0,leading:0,bottom:0,trailing:0)
}
class UIButton: UIView {
  struct Configuration{
    var title:String?
    var image:UIImage?
    var contentInsets=NSDirectionalEdgeInsets.zero
    var imagePadding:CGFloat=4
    var baseForegroundColor:UIColor?
    static func plain()->Self{Self()}
  }
  var configuration:Configuration?{
    didSet{
      if let title=configuration?.title{self.title=title}
      if let color=configuration?.baseForegroundColor{titleColor=color}
    }
  }
  enum ButtonType { case system, custom }
  enum State { case normal }
  enum Event { case touchUpInside, primaryActionTriggered }
  var title: String?
  let titleLabel:UILabel?=UILabel()
  var currentTitle:String?{title}
  private var titleColor:UIColor?
  func setTitleColor(_ color:UIColor?,for state:State){titleColor=color;titleLabel?.textColor=color ?? .label}
  override func sizeThatFits(_ size:CGSize)->CGSize{
    let points=titleLabel?.font.pointSize ?? 17
    let width=(title ?? "").reduce(0.0){ $0+($1.isASCII ? 0.57:1.0) }*points+12
    return CGSize(width:min(size.width,max(44,width)),height:max(44,points*1.35))
  }
  var action: UIAction?
  convenience init(type: ButtonType) { self.init(frame: .zero) }
  convenience init(configuration:Configuration,primaryAction:UIAction?=nil){
    self.init(type:.system)
    self.title=primaryAction?.title
    self.action=primaryAction
    self.configuration=configuration
  }
  convenience init(type: ButtonType, primaryAction: UIAction) {
    self.init(type: type)
    self.action = primaryAction
    self.title = primaryAction.title
  }
  func setTitle(_ title: String?, for state: State) { self.title = title;titleLabel?.text=title }
  func addAction(_ action: UIAction, for event: Event) { self.action = action }
  func addTarget(_ target:AnyObject?,action:@escaping (UIButton)->Void,for event:Event){
    self.action=UIAction{[weak self] _ in if let self{action(self)}}
  }
  func addTarget(_ target:AnyObject?,action:@escaping ()->Void,for event:Event){
    self.action=UIAction{_ in action()}
  }
  func addTarget<T:AnyObject>(_ target:T,action:@escaping (T)->(UIButton)->Void,for event:Event){
    addTarget(target,action:{[weak target] sender in if let target{action(target)(sender)}},for:event)
  }
  func addTarget<T:AnyObject>(_ target:T,action:@escaping (T)->()->Void,for event:Event){
    addTarget(target,action:{[weak target] in if let target{action(target)()}},for:event)
  }
  override func content() -> PocketElement? {
    let activate={if let action=self.action{action.handler(action)}}
    var button: PocketElement
    if let style=configuration,let image=style.image{
      let insets=style.contentInsets
      button=Button(action:activate){
        HStack(spacing:style.imagePadding){
          Image(uiImage:image)
          if let title,!title.isEmpty{Text(title)}
        }.padding(EdgeInsets(top:insets.top,leading:insets.leading,bottom:insets.bottom,trailing:insets.trailing))
      }
      if let label=accessibilityLabel{button=button.accessibilityLabel(label)}
    }else{button=Button(title ?? "",action:activate)}
    if let titleColor{return button.tint(Color(titleColor))}
    return button
  }
}

struct UIViewRepresentableContext<Representable: UIViewRepresentable> {
  let coordinator: Representable.Coordinator
  var environment:EnvironmentValues{environmentValues}
}
protocol UIViewRepresentable: Primitive {
  associatedtype UIViewType: UIView
  associatedtype Coordinator = Void
  typealias Context = UIViewRepresentableContext<Self>
  func makeCoordinator() -> Coordinator
  func makeUIView(context: Context) -> UIViewType
  func updateUIView(_ uiView: UIViewType, context: Context)
}
extension UIViewRepresentable where Coordinator == Void {
  func makeCoordinator() {}
}
private final class Hosted<R: UIViewRepresentable> {
  let context: R.Context
  let view: R.UIViewType
  private var controller:UIViewController?
  init(_ representable: R) {
    context = R.Context(coordinator: representable.makeCoordinator())
    view = representable.makeUIView(context: context)
    if view.owningController==nil {
      controller=UIViewController()
      controller?.view=view
    }
  }
}
extension UIViewRepresentable {
  func emit(_ parent: UInt32, _ key: UInt64) {
    let entry = retainObject(key) { Hosted(self) }
    updateUIView(entry.view, context: entry.context)
    entry.view.preview().emit(parent, key)
  }
}

typealias _ColorLiteralType=UIColor
extension UIColor:_ExpressibleByColorLiteral {
  init(_colorLiteralRed red:Float,green:Float,blue:Float,alpha:Float){
    self.init(red:Double(red),green:Double(green),blue:Double(blue),alpha:Double(alpha))
  }
}
extension UIView {
  @discardableResult func endEditing(_ force:Bool)->Bool {resignKeyboard()}
}
class UIImageView:UIView{
  var image:UIImage?{didSet{if oldValue !== image{start=uptime()}}}
  var animationImages:[UIImage]?
  var animationRepeatCount=0
  var animationDuration=0.0
  private var start=uptime()
  private var running=false
  private var stopped=false
  private var frames:[UIImage]?{running ? animationImages ?? image?.images:image?.images}
  private var duration:Double{
    animationDuration>0 ? animationDuration:(image?.duration ?? 0)>0 ? image!.duration:Double(frames?.count ?? 1)/30
  }
  var isAnimating:Bool{
    !stopped && (frames?.count ?? 0)>1 && (animationRepeatCount<=0 || uptime()-start<duration*Double(animationRepeatCount))
  }
  convenience init(image:UIImage?){
    self.init(frame:CGRect(origin:.zero,size:image?.size ?? .zero))
    self.image=image
  }
  func startAnimating(){start=uptime();stopped=false;running=true}
  func stopAnimating(){stopped=true;running=false}
  override func content()->PocketElement?{
    let images=frames ?? []
    let active=isAnimating && visibleBranch && !environmentValues.accessibilityReduceMotion && duration.isFinite
    let step=max(1.0/60,duration/Double(max(1,images.count)))
    let elapsed=max(0,uptime()-start)
    let selected:UIImage?
    if active{selected=images[Int(elapsed/step)%images.count]}
    else{selected=image?.images?.first ?? image ?? images.first}
    guard let selected else{return nil}
    var view=Image(uiImage:selected)
    switch contentMode{
    case .scaleAspectFill:view=view.resizable().scaledToFill()
    case .scaleAspectFit:view=view.resizable().scaledToFit()
    case .center:break
    default:view=view.resizable();view.fit="fill"
    }
    return PocketElement(.timeline,active ? String(step):"-1",view)
  }
}
class UITableView:UIView{
  private static let defaults=UITableView()
  static func appearance()->UITableView{defaults}
}
class UITableViewCell:UIView{
  enum SelectionStyle{case none,blue,gray,`default`}
  var selectionStyle:SelectionStyle = .default
  private static let defaults=UITableViewCell()
  static func appearance()->UITableViewCell{defaults}
}
protocol UITextFieldDelegate:AnyObject {
  func _pocketEdit(_ field:UITextField,location:Int,length:Int,replacement:String)->Bool
  func textFieldShouldReturn(_ textField:UITextField)->Bool
  func textFieldDidBeginEditing(_ textField:UITextField)
  func textFieldDidEndEditing(_ textField:UITextField)
}
extension UITextFieldDelegate{
  func _pocketEdit(_ field:UITextField,location:Int,length:Int,replacement:String)->Bool{true}
  func textFieldShouldReturn(_ textField:UITextField)->Bool{true}
  func textFieldDidBeginEditing(_ textField:UITextField){}
  func textFieldDidEndEditing(_ textField:UITextField){}
}
struct UITextInputMode{
  let primaryLanguage:String?
  // Keyboard choice is controlled by the browser. Do not query host keyboards.
  static let activeInputModes:[Self]=[]
}
enum UITextAutocorrectionType{case `default`,no,yes}
enum UIReturnKeyType:String{case `default`,done,go,next,search,send,join,route,continueKey,emergencyCall}
class UITextField:UIView {
  var returnKeyType:UIReturnKeyType = .default
  enum ViewMode {case never,whileEditing,unlessEditing,always}
  var clearButtonMode=ViewMode.never
  enum Event:Hashable{case editingChanged,editingDidBegin,editingDidEnd,editingDidEndOnExit,primaryActionTriggered}
  weak var delegate:(any UITextFieldDelegate)?
  var textInputContextIdentifier:String?{nil}
  var textInputMode:UITextInputMode?{nil}
  // UIKit exposes an optional text property, but clearing a text field
  // leaves an empty string for delegates editing its first character.
  var text:String?=""{didSet{
    if text==nil{text=""}
    endOfDocument=text?.utf16.count ?? 0
  }}
  var placeholder:String?
  var font:UIFont?
  var textColor:UIColor?
  var textAlignment:NSTextAlignment = .natural
  var keyboardType:UIKeyboardType = .default
  var autocorrectionType:UITextAutocorrectionType = .default
  var autocapitalizationType:UITextAutocapitalizationType = .sentences
  var isSecureTextEntry=false
  private(set) var isFirstResponder=false
  private var actions:[Event:[(UITextField)->Void]]=[:]
  func addTarget<T:AnyObject>(_ target:T,action:@escaping (T)->(UITextField)->Void,for event:Event){
    actions[event,default:[]].append{[weak target] field in if let target{action(target)(field)}}
  }
  func addTarget<T:AnyObject>(_ target:T,action:@escaping (T)->()->Void,for event:Event){
    actions[event,default:[]].append{[weak target] _ in if let target{action(target)()}}
  }
  func addAction(_ action:UIAction,for event:Event){
    actions[event,default:[]].append{_ in action.handler(action)}
  }
  func sendActions(for event:Event){for action in actions[event] ?? []{action(self)}}
  private func focus(_ value:Bool){
    guard isFirstResponder != value else{return}
    isFirstResponder=value
    if value{delegate?.textFieldDidBeginEditing(self)}
    else{delegate?.textFieldDidEndEditing(self)}
    sendActions(for:value ? .editingDidBegin:.editingDidEnd)
  }
  @discardableResult func becomeFirstResponder()->Bool{focus(true);return true}
  @discardableResult func resignFirstResponder()->Bool{focus(false);return true}
  override func preview()->PocketElement{
    let f=font ?? .systemFont(ofSize:17)
    let alignment:TextAlignment=textAlignment == .center ? .center:textAlignment == .right ? .trailing:.leading
    let field=PocketElement(isSecureTextEntry ? .secure:.field,(placeholder ?? "")+"\0"+(text ?? "")){ [weak self] _ in
      guard let self else{return}
      let proposed=inputText
      if let delegate {
        let old=text ?? ""
        let prefix=old.prefix(zip(old,proposed).prefix{$0.0==$0.1}.count)
        let previous=old.dropFirst(prefix.count)
        let next=proposed.dropFirst(prefix.count)
        let suffix=zip(previous.reversed(),next.reversed()).prefix{$0.0==$0.1}.count
        guard delegate._pocketEdit(self,location:prefix.utf16.count,length:previous.dropLast(suffix).utf16.count,
          replacement:String(next.dropLast(suffix))) else{return}
      }
      text=proposed
      sendActions(for:.editingChanged)
    }
    return field.font(.system(size:f.pointSize,weight:f.weight,design:f.mono ? .monospaced:f.design))
      .foregroundStyle(Color(textColor ?? .label)).multilineTextAlignment(alignment)
      .keyboardType(keyboardType).autocapitalization(autocapitalizationType)
      .autocorrectionDisabled(autocorrectionType == .no)
      .focused(Binding(get:{self.isFirstResponder},set:{self.focus($0)}))
      .onSubmit{
        if self.delegate?.textFieldShouldReturn(self) != false {
          self.sendActions(for:.editingDidEndOnExit)
          self.sendActions(for:.primaryActionTriggered)
        }
      }
  }
  var beginningOfDocument:Int{0}
  var endOfDocument=0
  func textRange(from start:Int,to end:Int)->Range<Int>?{
    guard start>=0,end>=start,end<=endOfDocument else{return nil}
    return start..<end
  }
  var selectedTextRange:Range<Int>?{didSet{pendingTextSelection=selectedTextRange}}
  private static let defaults=UITextField()
  static func appearance()->UITextField {defaults}
  var tintColor:UIColor?
}
protocol UISearchBarDelegate:AnyObject{
  func searchBar(_ searchBar:UISearchBar,textDidChange searchText:String)
  func searchBarSearchButtonClicked(_ searchBar:UISearchBar)
  func searchBarCancelButtonClicked(_ searchBar:UISearchBar)
  func searchBarTextDidBeginEditing(_ searchBar:UISearchBar)
  func searchBarTextDidEndEditing(_ searchBar:UISearchBar)
}
extension UISearchBarDelegate{
  func searchBar(_ searchBar:UISearchBar,textDidChange searchText:String){}
  func searchBarSearchButtonClicked(_ searchBar:UISearchBar){}
  func searchBarCancelButtonClicked(_ searchBar:UISearchBar){}
  func searchBarTextDidBeginEditing(_ searchBar:UISearchBar){}
  func searchBarTextDidEndEditing(_ searchBar:UISearchBar){}
}
enum UISearchBarStyle{case `default`,prominent,minimal}
class UISearchBar:UIView {
  var backgroundImage:UIImage?
  let searchTextField=UITextField()
  weak var delegate:(any UISearchBarDelegate)?
  var searchBarStyle:UISearchBarStyle = .default
  var text:String?{get{searchTextField.text}set{searchTextField.text=newValue}}
  var placeholder:String?{get{searchTextField.placeholder}set{searchTextField.placeholder=newValue}}
  var autocapitalizationType:UITextAutocapitalizationType{
    get{searchTextField.autocapitalizationType}set{searchTextField.autocapitalizationType=newValue}
  }
  var autocorrectionType:UITextAutocorrectionType{
    get{searchTextField.autocorrectionType}set{searchTextField.autocorrectionType=newValue}
  }
  var enablesReturnKeyAutomatically=true
  var showsCancelButton=false
  var isFirstResponder:Bool{searchTextField.isFirstResponder}
  @discardableResult func becomeFirstResponder()->Bool{searchTextField.becomeFirstResponder()}
  @discardableResult func resignFirstResponder()->Bool{searchTextField.resignFirstResponder()}
  func setShowsCancelButton(_ value:Bool,animated:Bool){showsCancelButton=value}
  override init(frame:CGRect = .zero){
    super.init(frame:frame)
    searchTextField.addTarget(self,action:UISearchBar.changed,for:.editingChanged)
    searchTextField.addTarget(self,action:UISearchBar.began,for:.editingDidBegin)
    searchTextField.addTarget(self,action:UISearchBar.ended,for:.editingDidEnd)
    searchTextField.addTarget(self,action:UISearchBar.search,for:.editingDidEndOnExit)
  }
  private func changed(){delegate?.searchBar(self,textDidChange:text ?? "")}
  private func began(){delegate?.searchBarTextDidBeginEditing(self)}
  private func ended(){delegate?.searchBarTextDidEndEditing(self)}
  private func search(){
    if !enablesReturnKeyAutomatically || text?.isEmpty == false{delegate?.searchBarSearchButtonClicked(self)}
  }
  override func preview()->PocketElement{
    HStack(spacing:8){
      Image(systemName:"magnifyingglass").foregroundColor(.secondary)
      searchTextField.preview().submitLabel(.search).frame(maxWidth:.infinity)
      if text?.isEmpty == false {
        Button{self.text="";self.changed() } label:{Image(systemName:"xmark.circle.fill")}.accessibilityLabel("Clear search")
      }
      if showsCancelButton{
        Button("Cancel"){self.delegate?.searchBarCancelButtonClicked(self)}
      }
    }.padding(.horizontal,8)
  }
}
var pendingTextSelection:Range<Int>?
// A preview-local pasteboard never reads or changes the host clipboard.
final class UIPasteboard {
  static let general=UIPasteboard()
  var string:String?
  var url:URL?{
    get{string.flatMap{URL(string:$0)}}
    set{string=newValue?.absoluteString}
  }
  var hasStrings:Bool{string?.isEmpty==false}
  var hasURLs:Bool{url != nil}
}
var keyboardFocusDidChange:((Int,Int)->Void)?
