@_extern(wasm,module:"pocket_markdown",name:"parse")
private func parseMarkdown(_ input:UnsafePointer<UInt8>,_ count:Int32,_ blocks:Int32)->Int32
@_extern(wasm,module:"pocket_markdown",name:"read")
private func readMarkdown(_ output:UnsafeMutablePointer<UInt32>,_ count:Int32)

// The scratch buffer belongs to this app's scene. Copy the compact table
// before invoking any app code that may parse a second document.
func markdownRuns(_ bytes:[UInt8],blocks:Bool)->[UInt32]?{
  if bytes.isEmpty{return []}
  guard bytes.count<=2*1024*1024 else{return nil}
  let n=bytes.withUnsafeBufferPointer{
    parseMarkdown($0.baseAddress!,Int32($0.count),blocks ? 1:0)
  }
  guard n>=0,n<=8192*7,n%7==0 else{return nil}
  if n==0{return []}
  var result=[UInt32](repeating:0,count:Int(n))
  result.withUnsafeMutableBufferPointer{readMarkdown($0.baseAddress!,n)}
  return result
}
