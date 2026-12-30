#sourceLocation(file:"PocketSwift+Printf.swift",line:1)
// A Swift Int is 32 bits in web previews. A localized %lld slot still
// takes eight bytes. Passing an Int directly can read padding or consume
// part of the next argument. Preserve Foundation's formatter and locale.
extension String {
  init(pocketFormat format:String,locale:Locale?=nil,_ values:CVarArg...){
    self.init(pocketFormat:format,locale:locale,arguments:values)
  }
  init(pocketFormat format:String,locale:Locale?=nil,arguments:[CVarArg]){
    guard format.contains("ll") || format.contains("q") else{
      self.init(format:format,locale:locale,arguments:arguments)
      return
    }
    self.init(format:format,locale:locale,arguments:Self.pocketArguments(format,arguments))
  }
  private static func pocketArguments(_ format:String,_ arguments:[CVarArg])->[CVarArg]{
    var values=arguments
    let bytes=Array(format.utf8)
    var i=0,next=0
    func take(_ char:UInt8)->Bool{
      guard i<bytes.count,bytes[i]==char else{return false}
      i+=1
      return true
    }
    func digits()->Int{
      var n=0
      while i<bytes.count,bytes[i]>=48,bytes[i]<=57{
        n=Swift.min(100000,n*10+Int(bytes[i]-48))
        i+=1
      }
      return n
    }
    func position()->Int?{
      let start=i,n=digits()
      if n>0,take(36){return n-1}
      i=start
      return nil
    }
    func width(){
      if take(42){if position()==nil{next+=1}}else{_=digits()}
    }
    while i<bytes.count{
      guard take(37) else{i+=1;continue}
      if take(37){continue}
      let explicit=position()
      while i<bytes.count,[32,35,39,43,45,48].contains(bytes[i]){i+=1}
      width()
      if take(46){width()}
      let wide=take(113) || (take(108) && take(108))
      let slot=explicit ?? next
      if explicit==nil{next+=1}
      if wide,i<bytes.count,[100,105,117,111,120,88].contains(bytes[i]),values.indices.contains(slot){
        if let n=values[slot] as? Int{values[slot]=Int64(n)}
        else if let n=values[slot] as? UInt{values[slot]=UInt64(n)}
        else if let n=values[slot] as? Int32{values[slot]=Int64(n)}
        else if let n=values[slot] as? UInt32{values[slot]=UInt64(n)}
      }
      i+=1
    }
    return values
  }
}
