#sourceLocation(file:"PocketSwift+FileSystem.swift",line:1)
import func WASILibc.rename

func NSSearchPathForDirectoriesInDomains(
  _ directory:FileManager.SearchPathDirectory, _ domainMask:FileManager.SearchPathDomainMask, _ expandTilde:Bool
)->[String]{
  FileManager.default.pocketDirectories(for:directory,in:domainMask).map(\.path)
}

extension URL {
  // Preview bookmarks describe only paths on a preopened WASI volume.
  // No security scope, host path or native bookmark bytes cross this boundary.
  private var bookmarkPath:String?{
    guard isFileURL else{return nil}
    let value=standardizedFileURL.path
    guard value.utf8.count<=2048,value.hasPrefix("/Pocket.storage/") || value.hasPrefix("/Pocket.bundle/") else{return nil}
    return value
  }
  func bookmarkData()throws->Data{
    guard let path=bookmarkPath else{throw CocoaError(.fileReadNoPermission)}
    return Data(("ps1:"+path).utf8)
  }
  init(resolvingBookmarkData bookmarkData:Data,bookmarkDataIsStale stale:inout Bool)throws{
    guard bookmarkData.count<=2052,let raw=String(data:bookmarkData,encoding:.utf8),raw.hasPrefix("ps1:") else{
      throw CocoaError(.fileReadCorruptFile)
    }
    let path=String(raw.dropFirst(4))
    self.init(fileURLWithPath:path)
    guard bookmarkPath==path else{throw CocoaError(.fileReadNoPermission)}
    stale = !FileManager.default.fileExists(atPath:path)
  }
  static var cachesDirectory:URL {URL(fileURLWithPath:"/Pocket.storage/Library/Caches",isDirectory:true)}
  static var documentsDirectory:URL {URL(fileURLWithPath:"/Pocket.storage/Documents",isDirectory:true)}
  static var applicationSupportDirectory:URL {URL(fileURLWithPath:"/Pocket.storage/Library",isDirectory:true)}
}
extension FileManager {
  func url(forUbiquityContainerIdentifier identifier:String?)->URL?{nil}
  func pocketDirectory(for directory:SearchPathDirectory,in domain:SearchPathDomainMask,
                       appropriateFor other:URL?,create shouldCreate:Bool)throws->URL{
    guard let url=pocketDirectories(for:directory,in:domain).first else{throw CocoaError(.fileNoSuchFile)}
    if shouldCreate{try createDirectory(at:url,withIntermediateDirectories:true)}
    return url
  }
  func containerURL(forSecurityApplicationGroupIdentifier group:String)->URL? {
    guard !group.isEmpty, group.utf8.count<=180,
          group.allSatisfy({ $0.isLetter || $0.isNumber || "-._".contains($0) }) else{return nil}
    let dir=URL(fileURLWithPath:"/Pocket.storage/Groups/group-"+group,isDirectory:true)
    do{try createDirectory(at:dir,withIntermediateDirectories:true);return dir}
    catch{return nil}
  }

  func pocketDirectories(for directory:SearchPathDirectory,in domainMask:SearchPathDomainMask)->[URL] {
    guard domainMask.contains(.userDomainMask) else{return []}
    switch directory {
    case .documentDirectory:return [.documentsDirectory]
    case .libraryDirectory,.applicationSupportDirectory:return [.applicationSupportDirectory]
    case .cachesDirectory:return [.cachesDirectory]
    default:return []
    }
  }
}

// Corelibs does not implement .atomic on WASI. Stage the encoded bytes in
// the same preopened directory, then replace the destination via path_rename.
struct PocketWriteOptions:OptionSet {
  let rawValue:Int
  static let atomic=Self(rawValue:1)
  // Hint only. The isolated WASI volume has no device lock state.
  static let completeFileProtection=Self(rawValue:2)
}
extension Data {
  func pocketWrite(to url:URL,options:PocketWriteOptions)throws {
    let temp=url.deletingLastPathComponent().appendingPathComponent(UUID().uuidString+".tmp")
    try write(to:temp)
    if WASILibc.rename(temp.path,url.path) != 0{
      try? FileManager.default.removeItem(at:temp)
      throw CocoaError(.fileWriteUnknown)
    }
  }
}
extension String {
  func write(to url:URL,atomically:Bool,encoding:String.Encoding)throws {
    guard let contents=data(using:encoding) else{throw CocoaError(.fileWriteInapplicableStringEncoding)}
    if !atomically {try contents.write(to:url);return}
    try contents.pocketWrite(to:url,options:.atomic)
  }
}
