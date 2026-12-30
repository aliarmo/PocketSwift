#sourceLocation(file:"PocketSwift+Transferable.swift",line:1)
// Export is demand-driven. A Swift representation runs once when the user
// taps ShareLink, entirely inside the worker's virtual file system.
protocol Transferable {
  associatedtype Representation: TransferRepresentation
  @TransferRepresentationBuilder<Self> static var transferRepresentation: Representation { get }
}
protocol TransferRepresentation<Item> {
  associatedtype Item
  func exportPreview(_ item: Item) async throws -> (String, Data)
}
@resultBuilder enum TransferRepresentationBuilder<Item> {
  static func buildExpression(_ value:ProxyRepresentation<Item>)->ProxyRepresentation<Item>{value}
  static func buildExpression<R: TransferRepresentation>(_ value: R) -> R where R.Item == Item {
    value
  }
  static func buildBlock<R: TransferRepresentation>(_ value: R) -> R where R.Item == Item {
    value
  }
}

struct ProxyRepresentation<Item>:TransferRepresentation {
  private let project:(Item) async throws->(String,Data)
  init(exporting:@escaping(Item)async throws->String){
    project={item in ("Text.txt",Data(try await exporting(item).utf8))}
  }
  init(exporting:@escaping(Item)async throws->Data){
    project={item in ("Data",try await exporting(item))}
  }
  init(exporting:@escaping(Item)async throws->URL){
    project={item in
      let url=try await exporting(item)
      if url.isFileURL{return (url.lastPathComponent,try Data(contentsOf:url))}
      return ("Link.txt",Data(url.absoluteString.utf8))
    }
  }
  func exportPreview(_ item:Item)async throws->(String,Data){try await project(item)}
}
struct SentTransferredFile {
  let file: URL
  init(_ file: URL, allowAccessingOriginalFile: Bool = false) { self.file = file }
}
struct FileRepresentation<Item>: TransferRepresentation {
  private let exporting: (Item) async throws -> SentTransferredFile
  private var suggestion: ((Item) -> String?)?

  init(exportedContentType: UTType, exporting: @escaping (Item) async throws -> SentTransferredFile) {
    self.exporting = exporting
  }
  func suggestedFileName(_ name: @escaping (Item) -> String?) -> Self {
    var copy = self
    copy.suggestion = name
    return copy
  }
  func exportPreview(_ item: Item) async throws -> (String, Data) {
    let url = try await exporting(item).file
    guard url.isFileURL else { throw CocoaError(.fileReadUnsupportedScheme) }
    return (suggestion?(item) ?? url.lastPathComponent, try Data(contentsOf: url))
  }
}
struct DataRepresentation<Item>: TransferRepresentation {
  private let type: UTType
  private let exporting: (Item) async throws -> Data
  private var suggestion: ((Item) -> String?)?

  init(exportedContentType: UTType, exporting: @escaping (Item) async throws -> Data) {
    self.type = exportedContentType
    self.exporting = exporting
  }
  func suggestedFileName(_ name: @escaping (Item) -> String?) -> Self {
    var copy = self
    copy.suggestion = name
    return copy
  }
  func exportPreview(_ item: Item) async throws -> (String, Data) {
    let name = suggestion?(item) ?? ("Export." + (type.preferredFilenameExtension ?? "txt"))
    return (name, try await exporting(item))
  }
}
extension ShareLink {
  init<T: Transferable>(item: T,subject:Text?=nil,message:Text?=nil,preview: SharePreview? = nil, @ViewBuilder label: () -> Group) {
    self.label = label()
    share = {
      Task {
        do {
          guard let transfer = T.transferRepresentation as? any TransferRepresentation<T> else {
            throw CocoaError(.fileWriteUnknown)
          }
          let (name, data) = try await transfer.exportPreview(item)
          offer(name, data)
        } catch {
          offer(preview?.title ?? "Export", nil)
        }
      }
    }
  }
  init<T: Transferable>(_ title: String = "Share", item: T,subject:Text?=nil,message:Text?=nil, preview: SharePreview? = nil) {
    self.init(item:item,subject:subject,message:message,preview:preview){Label(title,systemImage:"square.and.arrow.up")}
  }
}
