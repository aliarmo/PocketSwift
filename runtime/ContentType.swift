struct UTType:Hashable {
  let accept:String
  let identifier:String
  private init(_ identifier: String, accept:String) {
    self.accept=accept
    self.identifier=identifier
  }
  init?(_ identifier:String){
    guard !identifier.isEmpty,identifier.utf8.count<=256 else{return nil}
    let known:[Self]=[.image,.png,.jpeg,.gif,.heic,.webP,.pdf,.plainText,.utf8PlainText,.markdown,.json,
      .audio,.movie,.text,.data,.item,.zip,.commaSeparatedText,.folder]
    self=known.first{$0.identifier==identifier} ?? Self(importedAs:identifier)
  }
  func conforms(to type:Self)->Bool{
    if self.identifier==type.identifier||type == .item{return true}
    if type == .data{return self != .folder && self != .item}
    if type == .image{return [.png,.jpeg,.gif,.heic,.webP].contains(self)}
    if type == .text{return [.plainText,.utf8PlainText,.markdown,.commaSeparatedText,.json].contains(self)}
    if type == .plainText{return [.utf8PlainText,.markdown].contains(self)}
    return false
  }
  init(exportedAs identifier:String,conformingTo parent:UTType? = nil) {
    self.identifier=identifier
    self.accept=parent?.accept ?? ""
  }
  init(importedAs identifier:String,conformingTo parent:UTType? = nil) {
    self.init(exportedAs:identifier,conformingTo:parent)
  }
  init?(filenameExtension name:String,conformingTo parent:UTType? = nil) {
    let ext=name.lowercased()
    // The browser receives a literal extension in <input accept>. Reject
    // separator characters instead of broadening the user's picker filter.
    guard !ext.isEmpty,ext.utf8.count<=64,ext.utf8.allSatisfy({
      (97...122).contains($0)||(48...57).contains($0)||$0==45||$0==95||$0==43
    }) else{return nil}
    switch ext {
    case "csv":self = .commaSeparatedText
    case "txt":self = .plainText
    case "md":self = .markdown
    case "json":self = .json
    case "pdf":self = .pdf
    case "png":self = .png
    case "jpg","jpeg":self = .jpeg
    case "heic":self = .heic
    case "webp":self = .webP
    case "gif":self = .gif
    case "zip":self = .zip
    default:self.init("dyn.pocket."+ext,accept:"."+ext)
    }
  }
  var preferredFilenameExtension:String? {
    guard accept.first=="." else{return nil}
    return String(accept.dropFirst().prefix(while:{$0 != ","}))
  }
  static let commaSeparatedText=Self("public.comma-separated-values-text",accept:".csv,text/csv")
  static let plainText=Self("public.plain-text",accept:".txt,text/plain")
  static let utf8PlainText=Self("public.utf8-plain-text",accept:".txt,text/plain")
  static let markdown=Self("net.daringfireball.markdown",accept:".md,text/markdown")
  static let text=Self("public.text",accept:"text/*")
  static let json=Self("public.json",accept:".json,application/json")
  static let pdf=Self("com.adobe.pdf",accept:".pdf,application/pdf")
  static let image=Self("public.image",accept:"image/*")
  static let audio=Self("public.audio",accept:"audio/*")
  static let movie=Self("public.movie",accept:"video/*")
  static let png=Self("public.png",accept:".png,image/png")
  static let jpeg=Self("public.jpeg",accept:".jpg,.jpeg,image/jpeg")
  static let gif=Self("com.compuserve.gif",accept:".gif,image/gif")
  static let heic=Self("public.heic",accept:".heic,image/heic")
  static let webP=Self("org.webmproject.webp",accept:".webp,image/webp")
  static let folder=Self("public.folder",accept:"")
  static let data=Self("public.data",accept:"")
  static let item=Self("public.item",accept:"")
  static let zip=Self("public.zip-archive",accept:".zip,application/zip")
}
