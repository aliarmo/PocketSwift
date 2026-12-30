#sourceLocation(file:"PocketSwift+Documents.swift",line:1)
final class FileWrapper {
  var preferredFilename:String?
  private(set) var filename:String?
  let regularFileContents:Data?
  var isRegularFile:Bool {regularFileContents != nil}
  let fileWrappers:[String:FileWrapper]?
  var isDirectory:Bool{fileWrappers != nil}
  init(regularFileWithContents contents:Data){
    regularFileContents=contents
    fileWrappers=nil
  }
  init(directoryWithFileWrappers children:[String:FileWrapper]){
    fileWrappers=children
    regularFileContents=nil
    for (name,child) in children{child.filename=name}
  }
  convenience init(pocketData:Data,filename name:String){
    self.init(regularFileWithContents:pocketData)
    preferredFilename=name
    filename=name
  }
}
struct FileDocumentReadConfiguration {
  let contentType:UTType
  let file:FileWrapper
}
struct FileDocumentWriteConfiguration {
  let contentType:UTType
  let existingFile:FileWrapper?
}
protocol FileDocument {
  typealias ReadConfiguration=FileDocumentReadConfiguration
  typealias WriteConfiguration=FileDocumentWriteConfiguration
  static var readableContentTypes:[UTType] {get}
  static var writableContentTypes:[UTType] {get}
  init(configuration:ReadConfiguration)throws
  func fileWrapper(configuration:WriteConfiguration)throws->FileWrapper
}
extension FileDocument {
  static var writableContentTypes:[UTType] {readableContentTypes}
}
struct FileWrapperDocumentWriter<Snapshot>{
  private let configuration:FileDocumentWriteConfiguration
  private let make:(Snapshot,FileDocumentWriteConfiguration)throws->FileWrapper
  init(_ configuration:FileDocumentWriteConfiguration,_ make:@escaping(Snapshot,FileDocumentWriteConfiguration)throws->FileWrapper){
    self.configuration=configuration
    self.make=make
  }
  func fileWrapper(for snapshot:Snapshot)throws->FileWrapper{try make(snapshot,configuration)}
}
protocol WritableDocument {
  associatedtype Snapshot:Sendable
  typealias WriteConfiguration=FileDocumentWriteConfiguration
  static var writableContentTypes:[UTType]{get}
  func snapshot(contentType:UTType)async throws->Snapshot
  func writer(configuration:sending WriteConfiguration)->sending FileWrapperDocumentWriter<Snapshot>
}
private struct FileExporter:SwiftUI.Primitive {
  let content:any View
  let presented:Binding<Bool>
  let type:UTType
  let filename:String?
  let completion:(Result<URL,Swift.Error>)->Void
  let write:()throws->FileWrapper
  private func offerFile(_ result:Result<FileWrapper,Swift.Error>){
    guard presented.wrappedValue else{return}
    do{
      let wrapper=try result.get()
      guard let data=wrapper.regularFileContents,data.count<=16*1024*1024 else{throw CocoaError(.fileWriteOutOfSpace)}
      var title=filename ?? wrapper.preferredFilename ?? "Untitled"
      if let ext=type.preferredFilenameExtension,!title.lowercased().hasSuffix("."+ext){title+="."+ext}
      guard !title.isEmpty,title != ".",title != "..",title.utf8.count<=255,
        !title.unicodeScalars.contains(where:{u in
          let v=u.value
          return v<32 || v==127 || v==47 || v==92 || (0x202a...0x202e).contains(v) || (0x2066...0x2069).contains(v)
        }) else{throw CocoaError(.fileWriteInvalidFileName)}
      offer(title,data)
    }catch{
      presented.wrappedValue=false
      completion(.failure(error))
    }
  }
  func emit(_ parent:UInt32,_ key:UInt64){
    content.emit(parent,SwiftUI.path(key,0))
    guard presented.wrappedValue,SwiftUI.visibleBranch else{return}
    PocketElement(.document,"save"){event in
      // The worker asks for the file exactly once when this modifier
      // appears. Redrawing the surrounding UI never serializes it again.
      if event.phase==22{
        offerFile(Result{try write()})
      } else if event.phase==19 {
        presented.wrappedValue=false
        guard event.x != 0 else{return}
        if event.x<0{completion(.failure(CocoaError(.fileWriteUnknown)));return}
        completion(.success(URL(fileURLWithPath:String(decoding:SwiftUI.input,as:UTF8.self))))
      }
    }.emit(parent,SwiftUI.path(key,1))
  }
}
// Snapshot asynchronously before creating the save node. The worker pairs
// the eventual download with the node that requested it during phase 22.
// Delayed completions must never attach to another document or ShareLink.
private struct PrepareExport<Document:WritableDocument>:SwiftUI.View {
  let presented:Binding<Bool>
  let document:Document?
  let type:UTType
  let filename:String?
  let completion:(Result<URL,Swift.Error>)->Void
  @State private var ready:FileWrapper?
  var body:some SwiftUI.View{
    if let ready{
      FileExporter(content:Group([]),presented:presented,type:type,filename:filename,completion:completion){ready}
    }else{
      Group([]).task{
        do{
          guard let document else{throw CocoaError(.fileWriteUnknown)}
          let snapshot=try await document.snapshot(contentType:type)
          guard !_Concurrency.Task.isCancelled,presented.wrappedValue else{return}
          let writer=document.writer(configuration:.init(contentType:type,existingFile:nil))
          ready=try writer.fileWrapper(for:snapshot)
        }catch{
          guard !_Concurrency.Task.isCancelled,presented.wrappedValue else{return}
          presented.wrappedValue=false
          completion(.failure(error))
        }
      }
    }
  }
  init(presented:Binding<Bool>,document:Document?,type:UTType,filename:String?,completion:@escaping(Result<URL,Swift.Error>)->Void){
    self.presented=presented;self.document=document;self.type=type;self.filename=filename;self.completion=completion
  }
}
extension View {
  func fileExporter<Document:FileDocument>(isPresented:Binding<Bool>,document:Document?,contentType:UTType,defaultFilename:String?=nil,onCompletion:@escaping(Result<URL,Swift.Error>)->Void)->some View{
    FileExporter(content:self,presented:isPresented,type:contentType,filename:defaultFilename,completion:onCompletion){
      guard let document else{throw CocoaError(.fileWriteUnknown)}
      return try document.fileWrapper(configuration:.init(contentType:contentType,existingFile:nil))
    }
  }
  func fileExporter<Document:WritableDocument>(isPresented:Binding<Bool>,document:Document?,contentType:UTType?=nil,defaultFilename:String?=nil,onCompletion:@escaping(Result<URL,Swift.Error>)->Void)->some View{
    let type=contentType ?? Document.writableContentTypes.first ?? .data
    return Group{
      self
      if isPresented.wrappedValue{
        PrepareExport(presented:isPresented,document:document,type:type,filename:defaultFilename,completion:onCompletion)
      }
    }
  }
}
extension URL {
  func startAccessingSecurityScopedResource()->Bool{
    isFileURL && standardizedFileURL.path.hasPrefix("/Pocket.inbox/")
  }
  func stopAccessingSecurityScopedResource(){}
}
private enum DocumentError:Swift.Error {case importFailed}
private struct FileImporter:SwiftUI.Primitive{
  let content:any View
  let presented:Binding<Bool>
  let types:[UTType]
  let multiple:Bool
  let completion:(Result<[URL],Swift.Error>)->Void
  var cancelled:(()->Void)?=nil
  func emit(_ parent:UInt32,_ key:UInt64){
    content.emit(parent,SwiftUI.path(key,0))
    if presented.wrappedValue && SwiftUI.visibleBranch {
      let accept=types.contains(.data) ? "":types.map(\.accept).joined(separator:",")
      PocketElement(.document,(multiple ? "many ":"one ")+accept){event in
        presented.wrappedValue=false
        guard event.phase==19,event.x != 0 else{cancelled?();return}
        guard event.x>0 else{completion(.failure(DocumentError.importFailed));return}
        let names=String(decoding:SwiftUI.input,as:UTF8.self).split(separator:"\0")
        let files=names.map{URL(fileURLWithPath:String($0))}
        completion(.success(files))
      }.emit(parent,SwiftUI.path(key,1))
    }
  }
}
enum DocumentBrowserAction{case pick}
protocol UIDocumentBrowserViewControllerDelegate:AnyObject{
  func documentBrowser(_ controller:UIDocumentBrowserViewController,didPickDocumentsAt documentURLs:[URL])
}
extension UIDocumentBrowserViewControllerDelegate{
  func responds(to action:DocumentBrowserAction)->Bool{true}
}
class UIDocumentBrowserViewController:UIViewController{
  weak var delegate:(any UIDocumentBrowserViewControllerDelegate)?
}
protocol UIDocumentPickerDelegate:AnyObject{
  func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL])
  func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController)
}
extension UIDocumentPickerDelegate{
  func documentPicker(_ controller:UIDocumentPickerViewController,didPickDocumentsAt urls:[URL]){}
  func documentPickerWasCancelled(_ controller:UIDocumentPickerViewController){}
}
final class UIDocumentPickerViewController:UIViewController{
  private let types:[UTType]
  private var picking=true
  weak var delegate:UIDocumentPickerDelegate?
  var allowsMultipleSelection=false
  override init(){types=[.data];super.init()}
  init(forOpeningContentTypes types:[UTType],asCopy:Bool=false){
    self.types=types
    super.init()
  }
  override func viewWillAppear(_ animated:Bool){picking=true}
  override func preview()->PocketElement{
    let dismiss=SwiftUI.environmentValues.dismiss
    let finish:([URL])->Void={ [weak self] files in
      guard let self else{return}
      dismiss()
      if files.isEmpty{self.delegate?.documentPickerWasCancelled(self)}
      else{self.delegate?.documentPicker(self,didPickDocumentsAt:files)}
    }
    // Security-scoped access never reaches the host. The existing file
    // importer stages copies only in the current preview's virtual inbox.
    let importer=FileImporter(content:Group([]),
      presented:Binding(get:{self.picking},set:{self.picking=$0}),
      types:types,multiple:allowsMultipleSelection,
      completion:{finish((try? $0.get()) ?? [])},cancelled:{finish([])})
    return PocketElement(.effect,"documentPicker",importer)
  }
}
extension View{
  func fileImporter(isPresented:Binding<Bool>,allowedContentTypes:[UTType],allowsMultipleSelection:Bool,onCompletion:@escaping(Result<[URL],Swift.Error>)->Void)->some View{
    FileImporter(content:self,presented:isPresented,types:allowedContentTypes,multiple:allowsMultipleSelection,completion:onCompletion)
  }
  func fileImporter(isPresented:Binding<Bool>,allowedContentTypes:[UTType],onCompletion:@escaping(Result<URL,Swift.Error>)->Void)->some View{
    fileImporter(isPresented:isPresented,allowedContentTypes:allowedContentTypes,allowsMultipleSelection:false){result in
      onCompletion(result.flatMap{urls in urls.first.map{.success($0)} ?? .failure(DocumentError.importFailed)})
    }
  }
}

// A link creates a local offer. The browser always asks before saving.
@_extern(wasm,module:"pocket_documents",name:"offer")
private func offerDocument(_ name:UnsafePointer<UInt8>,_ length:Int32,_ bytes:UnsafeRawPointer?,_ size:Int32)
private func offer(_ name:String,_ data:Data?){
  let data=data.flatMap{$0.count<=16*1024*1024 ? $0:nil}
  let bytes=Array(name.utf8.prefix(255))
  bytes.withUnsafeBufferPointer{title in
    guard let start=title.baseAddress else{return}
    (data ?? Data()).withUnsafeBytes{(p:UnsafeRawBufferPointer) in
      offerDocument(start,Int32(title.count),p.baseAddress,data==nil ? -1:Int32(p.count))
    }
  }
}
struct SharePreview {
  let title: String
  init(_ title: String) { self.title = title }
  init(_ title: String, image: Image) { self.title = title }
}
// Raw Data has no suggested filename. Inspect a small prefix only after the
// user asks to save. Keep the original bytes intact, including any BOM.
private func shareName(_ data:Data)->String{
  if data.starts(with:[0x25,0x50,0x44,0x46,0x2d]){return "Document.pdf"}
  if data.starts(with:[137,80,78,71,13,10,26,10]){return "Image.png"}
  if data.starts(with:[255,216,255]){return "Image.jpg"}
  if data.starts(with:[80,75,3,4]){return "Archive.zip"}
  let bytes=data.prefix(4096)
  guard !bytes.contains(0) else{return "Data"}
  let prefix=String(decoding:bytes,as:UTF8.self).drop(while:{$0.isWhitespace || $0=="\u{feff}"})
  if prefix.first=="{" || prefix.first=="[" {return "Export.json"}
  if let end=prefix.firstIndex(where:\.isNewline){
    let fields=prefix[..<end]
    if fields.contains("\t"){return "Export.tsv"}
    if fields.contains(","){return "Export.csv"}
  }
  return prefix.contains("\u{fffd}") ? "Data":"Text.txt"
}
struct ShareLink:View {
  private let label:Group
  private let share:()->Void
  init(item:URL,subject:Text?=nil,message:Text?=nil,preview:SharePreview? = nil,@ViewBuilder label:()->Group){
    self.label=label()
    share={
      if item.isFileURL{
        offer(item.lastPathComponent,try? Data(contentsOf:item))
      }else{
        offer("Link.txt",Data(item.absoluteString.utf8))
      }
    }
  }
  init(item:String,subject:Text?=nil,message:Text?=nil,preview:SharePreview? = nil,@ViewBuilder label:()->Group){
    self.label=label()
    share={offer("Text.txt",Data(item.utf8))}
  }
  init(_ title:String="Share",item:URL,subject:Text?=nil,message:Text?=nil,preview:SharePreview? = nil){self.init(item:item,subject:subject,message:message,preview:preview){Label(title,systemImage:"square.and.arrow.up")}}
  init(_ title:String="Share",item:String,subject:Text?=nil,message:Text?=nil,preview:SharePreview? = nil){self.init(item:item,subject:subject,message:message,preview:preview){Label(title,systemImage:"square.and.arrow.up")}}
  var body:some View {Button(action:share){label}}
}

class UIActivity:SwiftUI.NSObject{
  struct ActivityType:RawRepresentable,Hashable{
    let rawValue:String
    static let copyToPasteboard=Self(rawValue:"com.apple.UIKit.activity.CopyToPasteboard")
    static let mail=Self(rawValue:"com.apple.UIKit.activity.Mail")
    static let message=Self(rawValue:"com.apple.UIKit.activity.Message")
    static let airDrop=Self(rawValue:"com.apple.UIKit.activity.AirDrop")
  }
}
final class UIActivityViewController:UIViewController {
  var excludedActivityTypes:[UIActivity.ActivityType]?
  let items:[Any]
  override init(){items=[];super.init()}
  init(activityItems:[Any],applicationActivities:[Any]?){
    items=activityItems
    super.init()
  }
  override func preview()->PocketElement{
    let dismiss=environmentValues.dismiss
    return VStack(spacing:18){
      Text("Share").font(.headline)
      ForEach(items.indices,id:\.self){i in
        if let file=items[i] as? URL{
          ShareLink(file.isFileURL ? file.lastPathComponent : file.absoluteString,item:file)
        }else if let text=items[i] as? String{
          ShareLink("Save text",item:text)
        }else if let bytes=items[i] as? Data{
          Button("Save data"){offer(shareName(bytes),bytes)}
        }
      }
      Button(role:.close){dismiss()}
    }.padding()
  }
}
