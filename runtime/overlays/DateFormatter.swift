#sourceLocation(file:"PocketSwift+DateFormatter.swift",line:1)
import _FoundationICU

// WASI's CoreFoundation falls back to GMT. The Objective-C bridge used to
// set an explicit TimeZone traps. Use the same bundled ICU data as Calendar,
// including historical transitions, for both formatting and parsing.
class DateFormatter:Foundation.DateFormatter,@unchecked Sendable {
  private struct Settings:Equatable {
    let locale,zone,pattern:String
    let lenient:Bool
  }
  private var selectedZone:TimeZone?
  private var last:Settings?
  private var handle:UnsafeMutablePointer<UDateFormat?>?
  override var timeZone:TimeZone! {
    get{selectedZone ?? .current}
    set{selectedZone=newValue}
  }
  deinit{if let handle{swift_udat_close(handle)}}
  private func active()->UnsafeMutablePointer<UDateFormat?>?{
    let settings=Settings(locale:(locale ?? .current).identifier,zone:timeZone.identifier,pattern:dateFormat ?? "",lenient:isLenient)
    if settings==last{return handle}
    if let handle{swift_udat_close(handle)}
    last=settings
    let pattern=Array(settings.pattern.utf16)
    let zone=Array(settings.zone.utf16)
    var error=U_ZERO_ERROR
    handle=swift_udat_open(UDAT_PATTERN,UDAT_PATTERN,settings.locale,zone,Int32(zone.count),pattern,Int32(pattern.count),&error)
    if let handle{swift_udat_setLenient(handle,settings.lenient ? 1:0)}
    return handle
  }
  override func string(from date:Date)->String{
    guard let formatter=active() else{return ""}
    var status=U_ZERO_ERROR
    var buffer=[UInt16](repeating:0,count:128)
    var length=swift_udat_format(formatter,date.timeIntervalSince1970*1000,&buffer,128,nil,&status)
    if status==U_BUFFER_OVERFLOW_ERROR && length>0 && length<=1_048_576{
      status=U_ZERO_ERROR
      buffer=[UInt16](repeating:0,count:Int(length)+1)
      length=swift_udat_format(formatter,date.timeIntervalSince1970*1000,&buffer,length+1,nil,&status)
    }
    guard status.rawValue<=0,length>=0,length<=buffer.count else{return ""}
    return String(decoding:buffer.prefix(Int(length)),as:UTF16.self)
  }
  override func date(from string:String)->Date?{
    guard !string.isEmpty,let formatter=active() else{return nil}
    let input=Array(string.utf16)
    var status=U_ZERO_ERROR
    var position:Int32=0
    let millis=swift_udat_parse(formatter,input,Int32(input.count),&position,&status)
    guard status.rawValue<=0,position>0,millis.isFinite else{return nil}
    if position<input.count{
      let tail=String(decoding:input.dropFirst(Int(position)),as:UTF16.self)
      if !tail.allSatisfy({$0.isWhitespace}){return nil}
    }
    return Date(timeIntervalSince1970:millis/1000)
  }
}
