#sourceLocation(file:"PocketSwift+TextStorage.swift",line:1)
// Keep bridging-specific fonts, colors and attachments out of CFRunArray.
// In swift-corelibs on WASI, CFEqual can dispatch incompatible callbacks on
// the attribute dictionaries. Swift strings and run arrays also let an
// immutable editor snapshot share storage until the next mutation.
private func equalAttribute(_ a:Any?,_ b:Any?)->Bool{
  guard let a,let b else{return a==nil && b==nil}
  if let f=a as? UIFont{return (b as? UIFont)==f}
  if let l=a as? AnyHashable,let r=b as? AnyHashable{return l==r}
  return (a as AnyObject)===(b as AnyObject)
}

class NSAttributedString:Equatable,@unchecked Sendable{
  typealias Key=Foundation.NSAttributedString.Key
  typealias Attributes=[Key:Any]
  struct EnumerationOptions:OptionSet{
    let rawValue:UInt
    static let reverse=Self(rawValue:2)
    static let longestEffectiveRangeNotRequired=Self(rawValue:1<<20)
  }
  fileprivate struct Run{
    var end:Int
    let values:Attributes
  }
  fileprivate(set) var string:String
  fileprivate var runs:[Run]
  var length:Int{runs.last?.end ?? 0}
  init(string:String="",attributes:Attributes?=nil){
    self.string=string
    runs=string.isEmpty ? []:[Run(end:string.utf16.count,values:attributes ?? [:])]
  }
  init(attributedString text:NSAttributedString){
    string=text.string
    runs=text.runs
  }
  func copy(with zone:NSZone?=nil)->Any{NSAttributedString(attributedString:self)}
  func mutableCopy(with zone:NSZone?=nil)->Any{NSMutableAttributedString(attributedString:self)}
  fileprivate static func equal(_ a:Attributes,_ b:Attributes)->Bool{
    a.count==b.count && a.allSatisfy{equalAttribute($0.value,b[$0.key])}
  }
  func isEqual(to other:NSAttributedString)->Bool{
    if other===self{return true}
    if length != other.length || string != other.string{return false}
    var i=0,j=0
    while i<runs.count && j<other.runs.count{
      let a=runs[i],b=other.runs[j]
      if !Self.equal(a.values,b.values){return false}
      if a.end<=b.end{i+=1}
      if b.end<=a.end{j+=1}
    }
    return true
  }
  func isEqual(_ other:Any?)->Bool{(other as? NSAttributedString).map{isEqual(to:$0)} ?? false}
  static func ==(a:NSAttributedString,b:NSAttributedString)->Bool{a.isEqual(to:b)}
  fileprivate func safe(_ r:NSRange)->NSRange{
    let at=min(length,max(0,r.location))
    return NSRange(location:at,length:min(length-at,max(0,r.length)))
  }
  fileprivate func index(_ at:Int)->Int{
    var lo=0,hi=runs.count
    while lo<hi{
      let mid=(lo+hi)/2
      if runs[mid].end<=at{lo=mid+1}else{hi=mid}
    }
    return lo
  }
  private func start(_ i:Int)->Int{i>0 ? runs[i-1].end:0}
  func attributes(at location:Int,effectiveRange range:UnsafeMutablePointer<NSRange>?)->Attributes{
    let i=index(location)
    guard runs.indices.contains(i),location>=0 else{return [:]}
    range?.pointee=NSRange(location:start(i),length:runs[i].end-start(i))
    return runs[i].values
  }
  func attribute(_ key:Key,at location:Int,effectiveRange range:UnsafeMutablePointer<NSRange>?)->Any?{
    attributes(at:location,effectiveRange:range)[key]
  }
  func attribute(_ key:Key,at location:Int,longestEffectiveRange pointer:UnsafeMutablePointer<NSRange>?,in limit:NSRange)->Any?{
    let i=index(location)
    guard runs.indices.contains(i),location>=0 else{return nil}
    let value=runs[i].values[key]
    var left=i,right=i
    while left>0 && equalAttribute(value,runs[left-1].values[key]){left-=1}
    while right+1<runs.count && equalAttribute(value,runs[right+1].values[key]){right+=1}
    pointer?.pointee=NSIntersectionRange(safe(limit),NSRange(location:start(left),length:runs[right].end-start(left)))
    return value
  }
  // Enumeration snapshots the runs so callers can edit attributes in the
  // callback without affecting the set of ranges being visited.
  func enumerateAttributes(in requested:NSRange,options:EnumerationOptions=[],
                           using body:(Attributes,NSRange,UnsafeMutablePointer<Bool>)->Void){
    let range=safe(requested)
    guard range.length>0 else{return}
    let list=runs
    let begin=index(range.location),end=index(NSMaxRange(range)-1)
    var stop=false
    for n in begin...end{
      let i=options.contains(.reverse) ? end-n+begin:n
      let lo=max(i==0 ? 0:list[i-1].end,range.location),hi=min(list[i].end,NSMaxRange(range))
      body(list[i].values,NSRange(location:lo,length:hi-lo),&stop)
      if stop{break}
    }
  }
  func enumerateAttribute(_ key:Key,in range:NSRange,options:EnumerationOptions=[],
                          using body:(Any?,NSRange,UnsafeMutablePointer<Bool>)->Void){
    var current:NSRange?,value:Any?,stopped=false
    enumerateAttributes(in:range,options:options){attrs,part,stop in
      if let previous=current{
        if !options.contains(.longestEffectiveRangeNotRequired) && equalAttribute(value,attrs[key]){
          current=NSUnionRange(previous,part)
          return
        }
        body(value,previous,&stopped)
        if stopped{stop.pointee=true;return}
      }
      value=attrs[key]
      current=part
    }
    if let current,!stopped{body(value,current,&stopped)}
  }
  func attributedSubstring(from requested:NSRange)->NSAttributedString{
    let range=safe(requested)
    let part=NSAttributedString(string:(string as NSString).substring(with:range))
    part.runs=[]
    enumerateAttributes(in:range){attrs,piece,_ in
      part.runs.append(Run(end:NSMaxRange(piece)-range.location,values:attrs))
    }
    return part
  }
}
class NSMutableAttributedString:NSAttributedString,@unchecked Sendable{
  private var editingDepth=0
  func beginEditing(){editingDepth+=1}
  func endEditing(){
    editingDepth=max(0,editingDepth-1)
    if editingDepth==0{finishChanges()}
  }
  fileprivate func finishChanges(){}
  fileprivate func changed(_ range:NSRange,_ delta:Int,characters:Bool){}
  func setAttributedString(_ value:NSAttributedString){
    let old=length
    string=value.string
    runs=value.runs
    changed(NSRange(location:0,length:length),length-old,characters:true)
  }
  private func splice(_ range:NSRange,_ insert:[Run],count:Int){
    let lower=index(range.location),end=NSMaxRange(range)
    let upper=index(end),delta=count-range.length
    var replacement=[Run]()
    if lower<runs.count && (lower==0 ? 0:runs[lower-1].end)<range.location{
      replacement.append(Run(end:range.location,values:runs[lower].values))
    }
    for run in insert{
      replacement.append(Run(end:range.location+run.end,values:run.values))
    }
    if delta != 0{
      for i in upper..<runs.count{runs[i].end+=delta}
    }
    runs.replaceSubrange(lower..<upper,with:replacement)
    // Only the new boundaries can introduce adjacent identical runs.
    var i=min(runs.count-1,lower+replacement.count)
    while i>=max(1,lower){
      if Self.equal(runs[i].values,runs[i-1].values){runs.remove(at:i-1)}
      i-=1
    }
  }
  func replaceCharacters(in requested:NSRange,with value:NSAttributedString){
    let range=safe(requested)
    let pieces=value.runs,size=value.length
    if range.location==length{string+=value.string}
    else if let slice=Range(range,in:string){string.replaceSubrange(slice,with:value.string)}
    else{string=(string as NSString).replacingCharacters(in:range,with:value.string)}
    splice(range,pieces,count:size)
    changed(NSRange(location:range.location,length:size),size-range.length,characters:true)
  }
  func replaceCharacters(in requested:NSRange,with value:String){
    let range=safe(requested)
    let at=range.length==0 ? max(0,range.location-1):range.location
    replaceCharacters(in:range,with:NSAttributedString(string:value,attributes:attributes(at:at,effectiveRange:nil)))
  }
  func insert(_ value:NSAttributedString,at index:Int){
    replaceCharacters(in:NSRange(location:index,length:0),with:value)
  }
  func append(_ value:NSAttributedString){insert(value,at:length)}
  func deleteCharacters(in range:NSRange){replaceCharacters(in:range,with:"")}
  func setAttributes(_ values:Attributes?,range requested:NSRange){
    let r=safe(requested)
    if r.length>0{
      splice(r,[Run(end:r.length,values:values ?? [:])],count:r.length)
      changed(r,0,characters:false)
    }
  }
  private func update(_ range:NSRange,_ action:(inout Attributes)->Void){
    let range=safe(range)
    guard range.length>0 else{return}
    var pieces=[Run]()
    enumerateAttributes(in:range){attrs,r,_ in
      var copy=attrs
      action(&copy)
      pieces.append(Run(end:NSMaxRange(r)-range.location,values:copy))
    }
    splice(range,pieces,count:range.length)
    changed(range,0,characters:false)
  }
  func addAttribute(_ key:Key,value:Any,range:NSRange){update(range){$0[key]=value}}
  func addAttributes(_ values:Attributes,range:NSRange){update(range){$0.merge(values){_,new in new}}}
  func removeAttribute(_ key:Key,range:NSRange){update(range){$0[key]=nil}}
  fileprivate var isEditing:Bool{editingDepth>0}
}

@MainActor @preconcurrency protocol NSTextStorageDelegate:AnyObject{
  func textStorage(_ textStorage:NSTextStorage,didProcessEditing editedMask:NSTextStorage.EditActions,
                   range editedRange:NSRange,changeInLength delta:Int)
}
extension NSTextStorageDelegate{
  func textStorage(_ textStorage:NSTextStorage,didProcessEditing editedMask:NSTextStorage.EditActions,
                   range editedRange:NSRange,changeInLength delta:Int){}
}
final class NSTextStorage:NSMutableAttributedString,@unchecked Sendable{
  struct EditActions:OptionSet{
    let rawValue:UInt
    static let editedAttributes=Self(rawValue:1)
    static let editedCharacters=Self(rawValue:2)
  }
  weak var delegate:(any NSTextStorageDelegate)?
  private(set) var editedMask:EditActions=[]
  private(set) var editedRange=NSRange(location:NSNotFound,length:0)
  private(set) var changeInLength=0
  private var notifying=false
  fileprivate override func changed(_ range:NSRange,_ delta:Int,characters:Bool){
    guard delegate != nil else{return}
    // The callback range refers to the result, so translate the end of
    // earlier edits through subsequent insertions/removals in the batch.
    if editedMask.isEmpty{editedRange=range}
    else{
      let start=min(editedRange.location,range.location)
      let oldEnd=NSMaxRange(editedRange)
      let end=max(NSMaxRange(range),oldEnd>range.location ? oldEnd+delta:oldEnd)
      editedRange=NSRange(location:start,length:end-start)
    }
    editedMask.insert(characters ? .editedCharacters:.editedAttributes)
    changeInLength+=delta
    if !isEditing{finishChanges()}
  }
  fileprivate override func finishChanges(){
    guard !notifying,!editedMask.isEmpty else{return}
    notifying=true
    defer{notifying=false;editedMask=[];editedRange=NSRange(location:NSNotFound,length:0);changeInLength=0}
    delegate?.textStorage(self,didProcessEditing:editedMask,range:editedRange,changeInLength:changeInLength)
  }
}
