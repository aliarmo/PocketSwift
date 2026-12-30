#sourceLocation(file:"PocketSwift+StringTokenizer.swift",line:1)
@_extern(wasm,module:"pocket_text",name:"boundaries")
private func browserBoundaries(_ source:UnsafePointer<UInt8>,_ length:Int,_ unit:Int,
    _ locale:UnsafePointer<UInt8>,_ localeLength:Int,_ output:UnsafeMutablePointer<Int>,_ capacity:Int)->Int

let kCFStringTokenizerUnitWord:UInt=0
let kCFStringTokenizerUnitSentence:UInt=1
let kCFStringTokenizerUnitParagraph:UInt=2
let kCFStringTokenizerUnitLineBreak:UInt=3
let kCFStringTokenizerUnitWordBoundary:UInt=4
let kCFStringTokenizerAttributeLatinTranscription:UInt=1<<16
let kCFStringTokenizerAttributeLanguage:UInt=1<<17
struct CFStringTokenizerTokenType:OptionSet {
  let rawValue:UInt
  static let normal=Self(rawValue:1)
}
final class CFStringTokenizer {
  fileprivate var offsets:[Int]=[]
  fileprivate var at = -2
  fileprivate var base=0
}
func CFStringTokenizerCreate(_ allocator:UnsafeRawPointer?,_ text:CFString,_ range:CFRange,
    _ options:CFOptionFlags,_ locale:CFLocale?)->CFStringTokenizer? {
  let unit=Int(options & 0xffff)
  guard unit==0 || unit==1 || unit==4,text.utf8.count<=4*1024*1024,
        range.location>=0,range.length>=0,range.location<=text.utf16.count,
        range.length<=text.utf16.count-range.location,let bounds=Range(range,in:text) else{return nil}
  let result=CFStringTokenizer()
  result.base=range.location
  if range.length==0{return result}
  let input=Array(text[bounds].utf8),language=Array((locale?.identifier ?? "").utf8)
  let length=range.length
  var offsets=[Int](repeating:0,count:length*2)
  let count=browserBoundaries(input,input.count,unit,language,language.count,&offsets,length)
  guard count>=0 else{return nil}
  offsets.removeLast(offsets.count-count*2)
  result.offsets=offsets
  return result
}
func CFStringTokenizerAdvanceToNextToken(_ tokenizer:CFStringTokenizer)->CFStringTokenizerTokenType{
  guard tokenizer.at<tokenizer.offsets.count else{return []}
  tokenizer.at+=2
  return tokenizer.at<tokenizer.offsets.count ? .normal:[]
}
func CFStringTokenizerGetCurrentTokenRange(_ tokenizer:CFStringTokenizer)->CFRange {
  let i=tokenizer.at
  guard i>=0,i<tokenizer.offsets.count else{return CFRangeMake(NSNotFound,0)}
  let start=tokenizer.offsets[i]
  return CFRangeMake(start+tokenizer.base,tokenizer.offsets[i+1]-start)
}
// Intl.Segmenter does not infer readings or identify languages.
func CFStringTokenizerCopyCurrentTokenAttribute(_ tokenizer:CFStringTokenizer,_ attribute:CFOptionFlags)->CFTypeRef?{nil}
