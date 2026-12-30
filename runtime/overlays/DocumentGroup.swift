#sourceLocation(file:"PocketSwift+DocumentGroup.swift",line:1)
// The browser owns the original file. The document scene only edits a project-
// local copy and hands exports to the same explicit save dialog as fileExporter.
struct FileDocumentConfiguration<Document:FileDocument> {
  @Binding var document:Document
  let fileURL:URL?
  let isEditable:Bool
}

struct DocumentGroup<Document:FileDocument>: SwiftUI.DocumentSceneHost {
  private let create:(()->Document)?
  private let editor:(FileDocumentConfiguration<Document>)->SwiftUI.Group
  init(newDocument:@autoclosure @escaping ()->Document,
       @ViewBuilder editor:@escaping (FileDocumentConfiguration<Document>)->SwiftUI.Group){
    self.create=newDocument
    self.editor=editor
  }
  init(viewing type:Document.Type,
       @ViewBuilder viewer:@escaping (FileDocumentConfiguration<Document>)->SwiftUI.Group){
    self.create=nil
    self.editor=viewer
  }
  var root:any SwiftUI.View{PocketDocumentBrowser(create:create,editor:editor,launch:nil)}
  func window(launch:any SwiftUI.DocumentLaunchContent)->any SwiftUI.View{
    PocketDocumentBrowser(create:create,editor:editor,launch:launch)
  }
}

private enum CreateDocumentKey:EnvironmentKey{static let defaultValue:(()->Void)?=nil}
private extension EnvironmentValues {
  var pocketCreateDocument:(()->Void)? {
    get{self[CreateDocumentKey.self]}
    set{self[CreateDocumentKey.self]=newValue}
  }
}
struct NewDocumentButton:SwiftUI.View {
  @Environment(\.pocketCreateDocument) private var create
  private let title:String
  init(_ title:String="New Document"){self.title=title}
  var body:some SwiftUI.View{
    Button(title){create?()}.disabled(create==nil)
  }
}
struct DocumentGroupLaunchScene:SwiftUI.DocumentLaunchContent {
  private let actions:()->SwiftUI.Group
  private let background:()->SwiftUI.Group
  init(@ViewBuilder _ actions:@escaping ()->SwiftUI.Group,
       @ViewBuilder background:@escaping ()->SwiftUI.Group = {SwiftUI.Group([])}){
    self.actions=actions
    self.background=background
  }
  var root:any SwiftUI.View{actions()}
  func launchPage(create:@escaping ()->Void)->any SwiftUI.View{
    VStack(spacing:12){actions()}
      .environment(\.pocketCreateDocument,create)
      .padding().frame(maxWidth:.infinity)
      .background{background()}
  }
}

private struct PocketDocumentBrowser<Document:FileDocument>:SwiftUI.View{
  let create:(()->Document)?
  let editor:(FileDocumentConfiguration<Document>)->SwiftUI.Group
  let launch:(any SwiftUI.DocumentLaunchContent)?
  @State private var active:Document?
  @State private var location:URL?
  @State private var type:UTType = .data
  @State private var files:[URL]=[]
  @State private var opening=false
  @State private var exporting=false
  @State private var revision=0
  @State private var saved=0
  @State private var failure:String?
  private var directory:URL{
    URL.documentsDirectory.appendingPathComponent("DocumentGroup",isDirectory:true)
  }
  private var editable:Bool{create != nil && Document.writableContentTypes.contains(type)}
  private func refresh(){
    guard let names=try? FileManager.default.contentsOfDirectory(atPath:directory.path) else{files=[];return}
    files=names.sorted().map{directory.appendingPathComponent($0)}
  }
  // Keep the exact name in FileWrapper, including the extension. A second
  // import of the same filename must not replace previously edited bytes.
  private func destination(_ name:String)throws->URL {
    let manager=FileManager.default
    try manager.createDirectory(at:directory,withIntermediateDirectories:true)
    let base=directory.appendingPathComponent(name)
    let ext=base.pathExtension
    let stem=base.deletingPathExtension().lastPathComponent
    for n in 1...1024 {
      let candidate=n==1 ? name : stem+" "+String(n)+(ext.isEmpty ? "" : "."+ext)
      guard candidate.utf8.count<=255 else{throw CocoaError(.fileWriteInvalidFileName)}
      let url=directory.appendingPathComponent(candidate)
      if !manager.fileExists(atPath:url.path){return url}
    }
    throw CocoaError(.fileWriteOutOfSpace)
  }
  private func write(_ bytes:Data,to url:URL)throws{
    guard bytes.count<=8*1024*1024 else{throw CocoaError(.fileWriteOutOfSpace)}
    try bytes.pocketWrite(to:url,options:.atomic)
  }
  private func save()throws{
    guard revision != saved,editable,let active,let location else{return}
    let existing=(try? Data(contentsOf:location)).map{FileWrapper(pocketData:$0,filename:location.lastPathComponent)}
    let wrapper=try active.fileWrapper(configuration:.init(contentType:type,existingFile:existing))
    guard let data=wrapper.regularFileContents else{throw CocoaError(.fileWriteUnsupportedScheme)}
    if data != existing?.regularFileContents{try write(data,to:location)}
    saved=revision
    failure=nil
  }
  private func newDocument(){
    guard let create,let kind=Document.writableContentTypes.first else{return}
    do{
      let name="Untitled"+(kind.preferredFilenameExtension.map{"."+$0} ?? "")
      location=try destination(name)
      type=kind
      active=create()
      revision+=1
      try save()
    }catch{failure="Cannot create document. "+error.localizedDescription}
  }
  private func open(_ result:Result<URL,Swift.Error>,importing:Bool){
    do{
      let url=try result.get()
      let data=try Data(contentsOf:url)
      let ext=url.pathExtension.lowercased()
      let kind=Document.readableContentTypes.first{$0.preferredFilenameExtension==ext} ?? Document.readableContentTypes.first ?? .data
      let copy=importing && create != nil && Document.writableContentTypes.contains(kind)
      let target=copy ? try destination(url.lastPathComponent) : url
      let file=FileWrapper(pocketData:data,filename:target.lastPathComponent)
      let document=try Document(configuration:.init(contentType:kind,file:file))
      if copy{try write(data,to:target)}
      type=kind
      location=target
      active=document
      saved=revision
      failure=nil
    }catch{failure="Cannot open document. "+error.localizedDescription}
  }
  private func close(){
    do{
      try save()
      active=nil
      location=nil
      failure=nil
      refresh()
    }catch{failure="Cannot save document. "+error.localizedDescription}
  }
  private func activate(_ url:URL)throws{
    guard url.isFileURL,FileManager.default.fileExists(atPath:url.path) else{throw CocoaError(.fileNoSuchFile)}
    try save()
    let owned=url.deletingLastPathComponent().standardizedFileURL.path==directory.standardizedFileURL.path
    open(.success(url),importing:!owned)
  }
  private func configuration(_ initial:Document,_ url:URL)->FileDocumentConfiguration<Document>{
    let binding=Binding<Document>(get:{active ?? initial},set:{value in
      guard editable,location==url else{return}
      active=value
      revision+=1
    })
    return .init(document:binding,fileURL:url,isEditable:editable)
  }
  private var browser:some SwiftUI.View{
    VStack(alignment:.leading,spacing:18){
      Text("Documents").font(.largeTitle).bold()
      if let launch,create != nil{
        SwiftUI.Group([launch.launchPage(create:newDocument)])
      }else if create != nil{
        Button("New Document",action:newDocument).buttonStyle(.borderedProminent)
      }
      Button("Open…"){opening=true}
      Divider()
      if !files.isEmpty{
        Text("In this preview").font(.headline)
        ScrollView{
          VStack(alignment:.leading,spacing:14){
            ForEach(files,id:\.self){file in
              Button(file.lastPathComponent){open(.success(file),importing:false)}
              Divider()
            }
          }
        }
      }
      Spacer(minLength:0)
    }
    .padding(22).frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading)
    .onAppear(perform:refresh)
    .fileImporter(isPresented:$opening,allowedContentTypes:Document.readableContentTypes){
      open($0,importing:true)
    }
  }
  var body:some SwiftUI.View{
    VStack(spacing:0){
      if let failure{Text(failure).foregroundColor(.red).font(.caption).padding(8)}
      if let active,let location{
        HStack{
          Button("Documents",action:close)
          Spacer()
          Text(location.lastPathComponent).font(.subheadline).lineLimit(1)
          Spacer()
          if editable{Button("Export"){exporting=true}}
        }.padding(12)
        Divider()
        editor(configuration(active,location)).id(location)
          .frame(maxWidth:.infinity,maxHeight:.infinity)
          .task(id:revision){
            guard revision != saved else{return}
            do{
              try await _Concurrency.Task.sleep(nanoseconds:200_000_000)
              try _Concurrency.Task.checkCancellation()
              try save()
            }catch is CancellationError{
            }catch{failure="Cannot save document. "+error.localizedDescription}
          }
          .fileExporter(isPresented:$exporting,document:active,contentType:type,defaultFilename:location.lastPathComponent){
            if case .failure(let error)=$0{failure="Cannot export document. "+error.localizedDescription}
          }
      }else{browser}
    }.onAppear{SwiftUI.previewDocumentAction=activate}
     .onDisappear{SwiftUI.previewDocumentAction=nil}
  }
}
