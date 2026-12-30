#sourceLocation(file:"PocketSwift+AttributedMarkdown.swift",line:1)
struct PresentationIntent:Hashable,Sendable{
  enum Kind:Hashable,Sendable{
    case paragraph,header(level:Int),codeBlock(languageHint:String?),blockQuote,unorderedList,orderedList,listItem(ordinal:Int)
  }
  struct IntentType:Hashable,Sendable{let kind:Kind;let identity:Int}
  let components:[IntentType]
  init(_ kind:Kind,identity:Int,parent:Self?=nil){
    components=[IntentType(kind:kind,identity:identity)]+(parent?.components ?? [])
  }
}
private enum PocketBlock:AttributedStringKey{
  typealias Value=PresentationIntent
  static let name="PocketSwift.Block"
}
private enum PocketImageLink:AttributedStringKey{
  typealias Value=URL
  static let name="PocketSwift.ImageLink"
}
extension AttributedString.Runs.Run{
  var presentationIntent:PresentationIntent?{self[PocketBlock.self]}
  var inlinePresentationIntent:InlinePresentationIntent?{self[PocketEmphasis.self]}
  var imageURL:URL?{self[PocketImageLink.self]}
}
extension AttributedString {
  struct MarkdownParsingOptions:Sendable,Hashable{
    enum InterpretedSyntax:Sendable,Hashable{case full,inlineOnly,inlineOnlyPreservingWhitespace}
    enum FailurePolicy:Sendable,Hashable{case throwError,returnPartiallyParsedIfPossible}
    var allowsExtendedAttributes=false
    var interpretedSyntax=InterpretedSyntax.full
    var failurePolicy=FailurePolicy.throwError
    var languageCode:String?
  }
  init(markdown text:String,options:MarkdownParsingOptions,baseURL:URL?=nil)throws{
    guard text.utf8.count<=2*1024*1024 else{throw CocoaError(.fileReadTooLarge)}
    let bytes=Array(text.utf8)
    let blocks=options.interpretedSyntax == .full
    guard let words=SwiftUI.markdownRuns(bytes,blocks:blocks) else{
      if options.failurePolicy == .throwError{throw CocoaError(.fileReadCorruptFile)}
      self.init(text)
      return
    }
    self.init("")
    func substring(_ i:Int)->String{
      let start=Int(words[i]),len=Int(words[i+1])
      return String(decoding:bytes[start..<(start+len)],as:UTF8.self)
    }
    for i in stride(from:0,to:words.count,by:7){
      let attributes=Int(words[i+2]),block=Int(words[i+3]),id=Int(words[i+4])
      var value=substring(i)
      if value.isEmpty && attributes&64 != 0{value="\u{fffc}"}
      var part=AttributedString(value)
      if blocks{
        let kind:PresentationIntent.Kind
        switch block{
        case 1...6:kind = .header(level:block)
        case 7:kind = .codeBlock(languageHint:nil)
        case 8:kind = .blockQuote
        case 9:kind = .unorderedList
        case 10:kind = .orderedList
        default:kind = .paragraph
        }
        part[PocketBlock.self]=PresentationIntent(kind,identity:id)
      }
      if attributes&63 != 0{part.inlinePresentationIntent=InlinePresentationIntent(rawValue:attributes&63)}
      if words[i+6]>0,let url=URL(string:substring(i+5),relativeTo:baseURL){
        if attributes&64 != 0{part[PocketImageLink.self]=url}
        else{part.link=url}
      }
      append(part)
    }
  }
}
