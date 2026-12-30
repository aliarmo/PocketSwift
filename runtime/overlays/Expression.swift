#sourceLocation(file:"PocketSwift+Expression.swift",line:1)
@_extern(wasm,module:"pocket_math",name:"evaluate")
private func pocketCalculate(_ bytes:UnsafePointer<UInt8>,_ count:Int32)->Double

// Calculator subset only. No object traversal, function dispatch, or code execution.
final class NSExpression {
  private let format:String
  init(format:String){self.format=format}
  func expressionValue(with object:Any?,context:NSMutableDictionary?)->Any?{
    guard !format.isEmpty,format.utf8.count<=4096 else{return nil}
    var text=format
    let value=text.withUTF8{pocketCalculate($0.baseAddress!,Int32($0.count))}
    guard value.isFinite else{return nil}
    return NSNumber(value:value)
  }
}
