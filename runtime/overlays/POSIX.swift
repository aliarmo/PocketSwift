#sourceLocation(file:"PocketSwift+POSIX.swift",line:1)
import WASILibc
// wasi-libc expresses this macro with a cast Swift cannot import. The other
// flags, open(), read(), write() and close() use the SDK's WASI definitions.
let O_CREAT:Int32=1<<12

@_extern(wasm,module:"pocket_documents",name:"lock")
private func changeFileLock(_ fd:Int32,_ operation:Int32)->Int32
@discardableResult func pocketFileLock(_ fd:Int32,_ operation:Int32)->Int32 {
  let status=changeFileLock(fd,operation)
  if status==0{return 0}
  errno=status
  return -1
}

// The single preview worker has no secondary Foundation thread or process.
public final class Progress:@unchecked Sendable {
  public var totalUnitCount:Int64
  public var completedUnitCount:Int64=0
  public private(set) var isCancelled=false
  public var cancellationHandler:(()->Void)?
  public init(totalUnitCount:Int64){self.totalUnitCount=totalUnitCount}
  public var fractionCompleted:Double{
    totalUnitCount>0 ? Double(completedUnitCount)/Double(totalUnitCount):0
  }
  public func cancel(){
    guard !isCancelled else{return}
    isCancelled=true
    cancellationHandler?()
  }
}
