// Canvas symbols are private drawing resources. They have no screen nodes,
// event slots or accessibility controls of their own. Record geometry at
// natural size and stamp it repeatedly into one binary drawing stream.
private(set) var symbolCapture: CanvasSymbols?
@_extern(wasm,module:"pocket_text",name:"width")
private func measureLabel(_ pointer:UnsafePointer<UInt8>,_ size:Int32,_ points:Double,_ weight:Int32,_ mono:Int32)->Double
func pocketTextWidth(_ value:String,_ points:Double,_ weight:Int32,_ mono:Bool)->Double{
  var text=value
  if text.isEmpty{return 0}
  if text.utf8.count>65536{return Double(text.count)*points*0.6}
  return text.withUTF8{measureLabel($0.baseAddress!,Int32($0.count),points,weight,mono ? 1:0)}
}
extension Font.Weight{
  var pocketWeight:Int32{
    switch self{
    case .ultraLight:return 100
    case .thin:return 200
    case .light:return 300
    case .regular:return 400
    case .medium:return 500
    case .semibold:return 600
    case .bold:return 700
    case .heavy:return 800
    case .black:return 900
    }
  }
}
extension GraphicsContext {
  struct ResolvedText{
    fileprivate let symbol:ResolvedSymbol
    func measure(in proposal:CGSize)->CGSize{
      CGSize(width:min(proposal.width,symbol.size.width),height:min(proposal.height,symbol.size.height))
    }
  }
  func resolve(_ text:Text)->ResolvedText{
    if stream.symbols==nil{stream.symbols=CanvasSymbols()}
    return ResolvedText(symbol:stream.symbols!.text(text,into:stream))
  }
  func draw(_ text:ResolvedText,at point:CGPoint,anchor:UnitPoint = .center){draw(text.symbol,at:point,anchor:anchor)}
  func draw(_ text:ResolvedText,in rect:CGRect){draw(text.symbol,in:rect)}
  func draw(_ text:Text,at point:CGPoint,anchor:UnitPoint = .center){draw(resolve(text),at:point,anchor:anchor)}
  func draw(_ text:Text,in rect:CGRect){draw(resolve(text),in:rect)}
}
final class CanvasSymbols {
  private struct Definition {
    let index: UInt32
    let view:any View
    let key:UInt64
  }
  private struct Proposal {
    var width=0.0, height=0.0
    var x:Double?,y:Double?
    var offset=CGPoint.zero
    var blur=0.0,alpha=1.0,points=17.0
    var ink=Color.primary.rgba
    var weight:Int32=400
    var mono=false
  }
  private var definitions:[AnyHashable:Definition]=[:]
  private var resolved:[AnyHashable:GraphicsContext.ResolvedSymbol]=[:]
  private var proposal=Proposal()
  private var recording=false
  private var width=0.0,height=0.0
  private var packet=[UInt32]()
  private var inlineCount:UInt32=0

  private func capture(_ view:any View,key:UInt64) {
    let previous=symbolCapture
    symbolCapture=self
    defer{symbolCapture=previous}
    view.emit(0,key)
  }
  func collect(_ labels:Group,key:UInt64){
    capture(labels,key:key)
  }
  func label(_ tag:PickerTag,_ key:UInt64){
    if recording {tag.content.emit(0,key);return}
    guard let id=tag.value as? AnyHashable,definitions[id]==nil else{return}
    definitions[id]=Definition(index:UInt32(definitions.count),view:tag.content,key:key)
  }
  func resolve(_ id:AnyHashable,into stream:GraphicsContext.Stream)->GraphicsContext.ResolvedSymbol?{
    if let symbol=resolved[id]{return symbol}
    guard let item=definitions[id] else{return nil}
    guard let symbol=encode(item,into:stream) else{return nil}
    resolved[id]=symbol
    return symbol
  }
  func text(_ text:Text,into stream:GraphicsContext.Stream)->GraphicsContext.ResolvedSymbol{
    let id=UInt32(definitions.count)+inlineCount
    inlineCount &+= 1
    return encode(Definition(index:id,view:text,key:UInt64(id)),into:stream)
      ?? GraphicsContext.ResolvedSymbol(index:id,size:.zero)
  }
  private func encode(_ item:Definition,into stream:GraphicsContext.Stream)->GraphicsContext.ResolvedSymbol?{
    proposal=Proposal()
    width=0
    height=0
    packet.removeAll(keepingCapacity:true)
    recording=true
    capture(item.view,key:item.key)
    recording=false
    guard width>0,height>0,!packet.isEmpty else{return nil}
    let symbol=GraphicsContext.ResolvedSymbol(index:item.index,size:CGSize(width:width,height:height))
    stream.words.append(contentsOf:[4,item.index,bits(width),bits(height),0,0,0,UInt32(packet.count)])
    stream.words.append(contentsOf:packet)
    return symbol
  }
  private func rgba(_ token:Substring)->UInt32 {
    let value=token.first=="#" ? UInt32(token.dropFirst(),radix:16) : nil
    let color=value ?? proposal.ink
    let alpha=UInt32((Double(color&255)*proposal.alpha).rounded())
    return (color & 0xffffff00)|alpha
  }
  private func primitive(_ op:UInt32,_ color:UInt32,_ radius:Double=0,_ line:Double=0) {
    let w=proposal.width>0 ? proposal.width:width
    let h=proposal.height>0 ? proposal.height:height
    let x=(proposal.x ?? width/2)+proposal.offset.x
    let y=(proposal.y ?? height/2)+proposal.offset.y
    packet.append(contentsOf:[op,color,bits(x),bits(y),bits(w),bits(h),bits(radius),bits(proposal.blur),bits(line)])
  }
  func record(_ element:PocketElement,_ key:UInt64){
    let before=proposal
    defer{proposal=before}
    if recording {
      let value=element.value
      switch element.kind {
      case .frame:
        let fields=value.split(separator:" ")
        if fields.count>=3 {
          if let w=Double(fields[1]),w>0{proposal.width=w;if width==0{width=w}}
          if let h=Double(fields[2]),h>0{proposal.height=h;if height==0{height=h}}
        }
      case .offset:
        let fields=value.split(separator:" ")
        if fields.count>=2,let x=Double(fields[0]),let y=Double(fields[1]){
          if fields.last=="absolute" {proposal.x=x;proposal.y=y}
          else{proposal.offset.x+=x;proposal.offset.y+=y}
        }
      case .opacity: proposal.alpha *= min(1,max(0,Double(value) ?? 1))
      case .effect where value.hasPrefix("blur "): proposal.blur=Double(value.dropFirst(5)) ?? 0
      case .size:proposal.points=Double(value) ?? 17
      case .font:if let style=Font.TextStyle(rawValue:value){proposal.points=UIFont.preferredFont(forTextStyle:style).pointSize}
      case .weight:proposal.weight=Font.Weight(rawValue:value)?.pocketWeight ?? 400
      case .textStyle:if value=="design monospaced"{proposal.mono=true}
      case .color:proposal.ink=UInt32(value.dropFirst(),radix:16) ?? proposal.ink
      case .shape:
        let fields=value.split(separator:" ")
        guard fields.count>=3 else{return}
        let kind=fields[0]
        let op:UInt32=kind=="circle" ? 3 : kind=="ellipse" ? 2 : 1
        let radius=kind=="capsule" ? max(width,height) : Double(kind) ?? 0
        primitive(op,rgba(fields[1]),radius,Double(fields[2]) ?? 0)
        return
      case .text,.image:
        let text=element.kind == .text ? value:String(value.split(separator:"\0").last ?? "")
        if width==0{width=element.kind == .text ? pocketTextWidth(text,proposal.points,proposal.weight,proposal.mono) : proposal.points}
        if height==0{height=proposal.points*1.24}
        let weight=Double(proposal.weight)*(proposal.mono ? -1:1)
        primitive(element.kind == .text ? 4:5,rgba("currentColor"),proposal.points,element.kind == .text ? weight:0)
        let size=text.utf8.count
        packet.append(UInt32(size))
        let start=packet.count*4
        packet.append(contentsOf:repeatElement(0,count:(size+3)/4))
        packet.withUnsafeMutableBytes{$0[start...].copyBytes(from:text.utf8)}
        return
      default:break
      }
    }
    element.children?.emit(0,SwiftUI.path(key,UInt64(element.kind.rawValue)))
  }
}
