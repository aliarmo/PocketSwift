#sourceLocation(file:"PocketSwift+PDF.swift",line:1)
// UIKit-compatible drawing commands. The lazy Rust module serializes pages,
// clips text to each rectangle and emits vector strokes and selectable text.
@_extern(wasm,module:"pocket_pdf",name:"begin")
private func pdfStart(_ width:Double,_ height:Double)
@_extern(wasm,module:"pocket_pdf",name:"page")
private func pdfPage()
@_extern(wasm,module:"pocket_pdf",name:"line")
private func pdfLine(_ x:Double,_ y:Double,_ endX:Double,_ endY:Double,_ width:Double,_ color:UInt32)
@_extern(wasm,module:"pocket_pdf",name:"text")
private func pdfText(_ p:UnsafePointer<UInt8>,_ n:Int32,_ x:Double,_ y:Double,_ width:Double,_ height:Double,_ size:Double,_ face:Int32,_ color:UInt32)
@_extern(wasm,module:"pocket_pdf",name:"finish")
private func pdfFinish()->Int32
@_extern(wasm,module:"pocket_pdf",name:"copy")
private func pdfCopy(_ p:UnsafeMutableRawPointer,_ size:Int32)
private var drawingPDF=false
private var strokeColor:UInt32=0
final class UIGraphicsPDFRendererContext{
  func beginPage(){if drawingPDF{pdfPage()}}
}
struct UIGraphicsPDFRenderer{
  let bounds:CGRect
  func pdfData(actions:(UIGraphicsPDFRendererContext)->Void)->Data{
    guard !drawingPDF,bounds.width>0,bounds.height>0 else{return Data()}
    drawingPDF=true
    defer{drawingPDF=false}
    strokeColor=0
    pdfStart(bounds.width,bounds.height)
    actions(UIGraphicsPDFRendererContext())
    let length=pdfFinish()
    guard length>0 else{return Data()}
    var bytes=Data(count:Int(length))
    bytes.withUnsafeMutableBytes{(buffer:UnsafeMutableRawBufferPointer) in
      if let p=buffer.baseAddress{pdfCopy(p,length)}
    }
    return bytes
  }
}
extension UIColor{
  fileprivate var pdfRGB:UInt32{
    func byte(_ v:Double)->UInt32{UInt32((max(0,min(1,v))*255).rounded())}
    return (byte(red)<<16) | (byte(green)<<8) | byte(blue)
  }
  func setStroke(){strokeColor=pdfRGB}
}
final class UIBezierPath{
  var lineWidth:CGFloat=1
  private var current:CGPoint?
  private var lines:[(CGPoint,CGPoint)]=[]
  func move(to point:CGPoint){current=point}
  func addLine(to point:CGPoint){
    if let current{lines.append((current,point))}
    current=point
  }
  func stroke(){
    guard drawingPDF else{return}
    for (a,b) in lines{pdfLine(a.x,a.y,b.x,b.y,lineWidth,strokeColor)}
  }
}
extension NSAttributedString{
  func draw(in rect:CGRect){
    guard drawingPDF,length>0 else{return}
    let attrs=attributes(at:0,effectiveRange:nil)
    let font=attrs[.font] as? UIFont ?? .systemFont(ofSize:12)
    let color=attrs[.foregroundColor] as? UIColor ?? .black
    let face:Int32=font.mono ? 3:font.weight == .bold ? 2:1
    let text=Array(string.utf8.prefix(65536))
    text.withUnsafeBufferPointer{bytes in
      if let p=bytes.baseAddress{
        pdfText(p,Int32(bytes.count),rect.minX,rect.minY,rect.width,rect.height,font.pointSize,face,color.pdfRGB)
      }
    }
  }
}

// Text-only PDFKit view. The Rust reader walks page content streams, never
// opens links or embedded files, and rejects protected or unsupported input.
@_extern(wasm,module:"pocket_pdf",name:"extract")
private func pdfExtract(_ p:UnsafeRawPointer,_ size:Int32,_ positions:Int32)->Int32
@_extern(wasm,module:"pocket_pdf",name:"copyExtracted")
private func pdfCopyExtracted(_ p:UnsafeMutableRawPointer,_ size:Int32)
// Set by the compiler when an app uses PDFKit geometry. Keep ordinary
// statement text extraction on its original, smaller wire format.
private let pdfGeometry:Int32=0
enum PDFDisplayBox {case mediaBox,cropBox,bleedBox,trimBox,artBox}
private struct PDFRun{
  let start,end:Int
  let x,y,dx,dy,hx,hy:Double
  // Clip the baseline to the selected UTF-16 units, then project both axes
  // onto the page. This also handles flipped and rotated text matrices.
  func box(_ lower:Int,_ upper:Int)->CGRect{
    let count=Double(end-start)
    let a=Double(max(lower,start)-start)/count
    let b=Double(min(upper,end)-start)/count
    return CGRect(x:x+min(dx*a,dx*b)+min(0,hx),y:y+min(dy*a,dy*b)+min(0,hy),
      width:abs(dx)*(b-a)+abs(hx),height:abs(dy)*(b-a)+abs(hy))
  }
}
final class PDFSelection {
  private let page:PDFPage
  private let range:NSRange
  private let box:CGRect
  var pages:[PDFPage]{[page]}
  var string:String?{
    guard let text=page.string,let indices=Range(range,in:text) else{return nil}
    return String(text[indices])
  }
  fileprivate init(page:PDFPage,range:NSRange,box:CGRect){
    self.page=page;self.range=range;self.box=box
  }
  func bounds(for page:PDFPage)->CGRect{page === self.page ? box:.zero}
}
final class PDFPage{
  let string:String?
  let numberOfCharacters:Int
  private let media,crop:CGRect
  private let runs:[PDFRun]
  fileprivate init(_ text:String,media:CGRect = .zero,crop:CGRect = .zero,runs:[PDFRun]=[]){
    string=text.isEmpty ? nil:text
    numberOfCharacters=text.utf16.count
    self.media=media;self.crop=crop;self.runs=runs
  }
  func bounds(for box:PDFDisplayBox)->CGRect{box == .mediaBox ? media:crop}
  func characterBounds(at index:Int)->CGRect{
    selection(for:NSRange(location:index,length:1))?.bounds(for:self) ?? .zero
  }
  func selection(for range:NSRange)->PDFSelection?{
    let start=range.location
    guard start>=0,start<numberOfCharacters,range.length>0,range.length<=numberOfCharacters-start else{return nil}
    let end=start+range.length
    var i=0,limit=runs.count
    while i<limit{
      let mid=i+(limit-i)/2
      if runs[mid].end<=start{i=mid+1}else{limit=mid}
    }
    guard i<runs.count,runs[i].start<end else{return nil}
    var box=runs[i].box(start,end)
    i+=1
    while i<runs.count,runs[i].start<end{
      let next=runs[i].box(start,end)
      let x=min(box.minX,next.minX),y=min(box.minY,next.minY)
      box=CGRect(x:x,y:y,width:max(box.maxX,next.maxX)-x,height:max(box.maxY,next.maxY)-y)
      i+=1
    }
    return PDFSelection(page:self,range:range,box:box)
  }
}
final class PDFDocument {
  private let pages:[PDFPage]
  var pageCount:Int{pages.count}
  var string:String?{pages.compactMap(\.string).joined(separator:"\n")}
  func page(at index:Int)->PDFPage?{pages.indices.contains(index) ? pages[index]:nil}
  convenience init?(url:URL){
    guard url.isFileURL,let bytes=try? Data(contentsOf:url) else{return nil}
    self.init(data:bytes)
  }
  init?(data:Data){
    guard !data.isEmpty,data.count<=16*1024*1024 else{return nil}
    let count=data.withUnsafeBytes{(buffer:UnsafeRawBufferPointer)->Int32 in
      guard let p=buffer.baseAddress else{return 0}
      return pdfExtract(p,Int32(buffer.count),pdfGeometry)
    }
    guard count>0,count<=(pdfGeometry==0 ? 4:9)*1024*1024 else{return nil}
    var text=[UInt8](repeating:0,count:Int(count))
    text.withUnsafeMutableBytes{buffer in
      if let p=buffer.baseAddress{pdfCopyExtracted(p,count)}
    }
    if pdfGeometry != 0{
      guard let decoded=text.withUnsafeBytes({Self.layout($0)}) else{return nil}
      pages=decoded
      return
    }
    guard text.last==0 else{return nil}
    pages=text.split(separator:0,omittingEmptySubsequences:false).dropLast().map{
      PDFPage(String(decoding:$0,as:UTF8.self))
    }
  }
  // Text pages with NUL separators, one 40-byte header and N text runs per
  // page, then a four-byte offset to the first header. Rust emits LE fields.
  private static func layout(_ buffer:UnsafeRawBufferPointer)->[PDFPage]?{
    let tail=buffer.count-4
    guard tail>=40 else{return nil}
    var index=tail
    func word()->UInt32{
      defer{index+=4}
      return UInt32(littleEndian:buffer.loadUnaligned(fromByteOffset:index,as:UInt32.self))
    }
    func coordinate()->Double{Double(Float(bitPattern:word()))}
    func rect()->CGRect{CGRect(x:coordinate(),y:coordinate(),width:coordinate(),height:coordinate())}
    let strings=Int(word())
    guard strings>0,strings<=tail else{return nil}
    index=strings
    var cursor=0,result=[PDFPage]()
    while cursor<strings{
      guard index<=tail-40,result.count<1024 else{return nil}
      let length=Int(word()),count=Int(word())
      let media=rect(),crop=rect()
      guard length<strings-cursor,buffer[cursor+length]==0,count<=(tail-index)/32 else{return nil}
      let text=String(decoding:buffer[cursor..<(cursor+length)],as:UTF8.self)
      var runs=[PDFRun]()
      runs.reserveCapacity(count)
      for _ in 0..<count{
        let start=Int(word()),end=Int(word())
        guard start>=(runs.last?.end ?? 0),start<end,end<=length else{return nil}
        runs.append(PDFRun(start:start,end:end,x:coordinate(),y:coordinate(),
          dx:coordinate(),dy:coordinate(),hx:coordinate(),hy:coordinate()))
      }
      result.append(PDFPage(text,media:media,crop:crop,runs:runs))
      cursor+=length+1
    }
    return index==tail ? result:nil
  }
}
