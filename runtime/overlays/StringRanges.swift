#sourceLocation(file:"PocketSwift+StringRanges.swift",line:1)
@_extern(wasm,module:"pocket_text",name:"segments")
private func segmentText(_ source:UnsafePointer<UInt8>,_ length:Int,_ sentence:Int,
                         _ output:UnsafeMutablePointer<Int>,_ capacity:Int)->Int
extension NSString.EnumerationOptions{
  static let __psbyWords=Self(rawValue:1<<19)
  static let __psbySentences=Self(rawValue:1<<20)
}
private func linguisticRanges(_ text:String,options:NSString.EnumerationOptions,
                              _ emit:(NSRange,NSRange)->Bool){
  guard !text.isEmpty,text.utf8.count<=4*1024*1024 else{return}
  let source=Array(text.utf8)
  let length=text.utf16.count
  var offsets=[Int](repeating:0,count:2*length)
  let count=segmentText(source,source.count,options.contains(.__psbySentences) ? 1:0,&offsets,length)
  guard count>0 else{return}
  for index in 0..<count{
    let i=options.contains(.reverse) ? count-index-1:index
    let start=offsets[2*i],end=offsets[2*i+1]
    let lower=i==0 ? 0:start
    let upper=i+1==count ? length:offsets[2*i+2]
    if !emit(.init(location:start,length:end-start),.init(location:lower,length:upper-lower)){break}
  }
}
extension String{
  func __psEnumerateSubstrings<R:RangeExpression>(in range:R,options:NSString.EnumerationOptions,
      _ body:(String?,Range<Index>,Range<Index>,inout Bool)->Void) where R.Bound==Index{
    let bounds=range.relative(to:self)
    var cursor=bounds.lowerBound,position=0,stop=false
    // Advance from the preceding word, not the beginning of a UTF-8 String.
    func at(_ offset:Int)->Index{
      cursor=utf16.index(cursor,offsetBy:offset-position)
      position=offset
      return cursor
    }
    linguisticRanges(String(self[bounds]),options:options){part,full in
      let lower=at(full.location),begin=at(part.location),end=at(part.location+part.length)
      let upper=at(full.location+full.length)
      body(options.contains(.substringNotRequired) ? nil:String(self[begin..<end]),begin..<end,lower..<upper,&stop)
      return !stop
    }
  }
}
// swift-corelibs-foundation enumerates the whole NSString for paragraphs
// and lines even when the caller provided a substring. AppKit/UIKit clip
// both ranges to the requested UTF-16 interval, including a partial line.
extension NSString{
  func __psEnumerateSubstrings(in range:NSRange,options:NSString.EnumerationOptions=[],
      using body:(String?,NSRange,NSRange,UnsafeMutablePointer<ObjCBool>)->Void){
    guard range.location>=0,range.location<length,range.length>0 else{return}
    let size=min(range.length,length-range.location)
    let slice=substring(with:NSRange(location:range.location,length:size)) as NSString
    if options.contains(.__psbyWords)||options.contains(.__psbySentences){
      var stop:ObjCBool=false
      linguisticRanges(slice as String,options:options){part,full in
        body(options.contains(.substringNotRequired) ? nil:slice.substring(with:part),
             NSRange(location:part.location+range.location,length:part.length),
             NSRange(location:full.location+range.location,length:full.length),&stop)
        return !stop.boolValue
      }
      return
    }
    slice.enumerateSubstrings(in:NSRange(location:0,length:slice.length),options:options){value,part,full,stop in
      let clipped=NSRange(location:range.location+part.location,length:part.length)
      let enclosing=NSRange(location:range.location+full.location,length:full.length)
      body(value,clipped,enclosing,stop)
    }
  }
}
