#sourceLocation(file:"PocketSwift+Paragraph.swift",line:1)
// Foundation owns the text and its UTF-16 ranges. The extra keys match
// TextKit's keys so serializers can round-trip arbitrary app attributes.
extension Foundation.NSAttributedString.Key{
  static let backgroundColor=Self("NSBackgroundColor")
  static let underlineStyle=Self("NSUnderline")
  static let underlineColor=Self("NSUnderlineColor")
  static let strikethroughStyle=Self("NSStrikethrough")
  static let strikethroughColor=Self("NSStrikethroughColor")
  static let paragraphStyle=Self("NSParagraphStyle")
  static let attachment=Self("NSAttachment")
  static let link=Self("NSLink")
  static let kern=Self("NSKern")
  static let baselineOffset=Self("NSBaselineOffset")
}
struct NSUnderlineStyle:OptionSet{
  let rawValue:Int
  static let single=Self(rawValue:1),thick=Self(rawValue:2),double=Self(rawValue:9)
  static let patternDot=Self(rawValue:0x100),patternDash=Self(rawValue:0x200)
}
enum NSWritingDirection:Int {case natural = -1,leftToRight,rightToLeft}
class NSParagraphStyle:Foundation.NSObject,NSCopying,NSMutableCopying{
  static let `default`=NSParagraphStyle()
  var alignment:NSTextAlignment = .natural
  var baseWritingDirection:NSWritingDirection = .natural
  var lineSpacing:CGFloat=0,lineHeightMultiple:CGFloat=0
  var minimumLineHeight:CGFloat=0,maximumLineHeight:CGFloat=0
  var firstLineHeadIndent:CGFloat=0,headIndent:CGFloat=0,tailIndent:CGFloat=0
  var paragraphSpacing:CGFloat=0,paragraphSpacingBefore:CGFloat=0
  static func defaultWritingDirection(forLanguage languageName:String?)->NSWritingDirection{
    let id=languageName ?? Locale.current.identifier
    return ["ar","he","fa","ur","yi","ps","sd"].contains(String(id.prefix(2))) ? .rightToLeft:.leftToRight
  }
  func copy(with zone:NSZone?=nil)->Any{mutableCopy(with:zone)}
  func mutableCopy(with zone:NSZone?=nil)->Any{
    let other=NSMutableParagraphStyle()
    other.alignment=alignment
    other.baseWritingDirection=baseWritingDirection
    other.firstLineHeadIndent=firstLineHeadIndent
    other.headIndent=headIndent
    other.tailIndent=tailIndent
    other.paragraphSpacing=paragraphSpacing
    other.paragraphSpacingBefore=paragraphSpacingBefore
    other.lineSpacing=lineSpacing
    other.lineHeightMultiple=lineHeightMultiple
    other.maximumLineHeight=maximumLineHeight
    other.minimumLineHeight=minimumLineHeight
    return other
  }
}
class NSMutableParagraphStyle:NSParagraphStyle{}
class NSTextTab:Foundation.NSObject{
  let alignment:NSTextAlignment,location:CGFloat
  init(textAlignment:NSTextAlignment,location:CGFloat,options:[String:Any]=[:]){
    self.alignment=textAlignment;self.location=location
    super.init()
  }
}
class NSTextAttachment:Foundation.NSObject {
  var image:UIImage?
  var bounds:CGRect = .zero
  var contents:Data?
  var fileType:String?
  override init(){super.init()}
  required init?(coder:NSCoder){super.init()}
  convenience init(image:UIImage){self.init();self.image=image}
  init(data:Data?,ofType type:String?){
    contents=data
    fileType=type
    if let data{image=UIImage(data:data)}
    super.init()
  }
}
extension NSAttributedString {
  convenience init(attachment:NSTextAttachment){
    self.init(string:"\u{fffc}",attributes:[.attachment:attachment])
  }
}
extension UIColor {
  static var placeholderText:UIColor{UIColor.secondaryLabel.withAlphaComponent(0.6)}
}
class CAShapeLayer:CALayer{
  var path:CGPath?
  var fillColor:CGColor?
  var strokeColor:CGColor?
  var lineWidth:CGFloat=1
}
class CATextLayer:CALayer{
  enum AlignmentMode {case natural,left,right,center,justified}
  var string:Any?,font:Any?
  var fontSize:CGFloat=12
  var foregroundColor:CGColor?
  var alignmentMode:AlignmentMode = .natural
  var isWrapped=false
}
enum CATransaction {
  // Scene changes for an action are already committed as a single patch.
  private static var actions=[Bool]()
  static func begin(){actions.append(actions.last ?? false)}
  static func setDisableActions(_ disabled:Bool){if !actions.isEmpty{actions[actions.count-1]=disabled}}
  static func disableActions()->Bool{actions.last ?? false}
  static func commit(){_ = actions.popLast()}
}
