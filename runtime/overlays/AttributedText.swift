#sourceLocation(file:"PocketSwift+AttributedText.swift",line:1)
extension Foundation.NSAttributedString.Key{
  static let font=Self("NSFont")
  static let foregroundColor=Self("NSColor")
}
extension NSString {
  func size(withAttributes attributes:[NSAttributedString.Key:Any]?=nil)->CGSize{
    let font=attributes?[.font] as? UIFont ?? .systemFont(ofSize:12)
    let lines=(self as String).split(separator:"\n",omittingEmptySubsequences:false)
    let width=lines.map{SwiftUI.pocketTextWidth(String($0),font.pointSize,font.weight.pocketWeight,font.mono)}.max() ?? 0
    return CGSize(width:width,height:Double(lines.count)*font.pointSize*1.2)
  }
}
