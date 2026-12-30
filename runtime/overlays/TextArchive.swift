#sourceLocation(file:"PocketSwift+TextArchive.swift",line:1)
// Local, versioned storage for editor snapshots only. Never instantiate a
// class named by a file, or invoke an Objective-C decoder. Native keyed
// archives and PocketSwift editor snapshots are different formats.
private enum SavedAttribute:Codable {
  case font(Double,String,String,Bool,Bool)
  case color([Double])
  case paragraph(String,Int,[Double])
  case url(URL),string(String),integer(Int),number(Double),data(Data)
  case attachment(Data,String?,[Double])
  init?(_ value:Any){
    switch value{
    case let f as UIFont:self = .font(f.pointSize,f.design.rawValue,f.weight.rawValue,f.mono,f.italic)
    case let c as UIColor:
      let light=c.resolvedColor(with:UITraitCollection(userInterfaceStyle:.light))
      let dark=c.resolvedColor(with:UITraitCollection(userInterfaceStyle:.dark))
      self = .color([light.red,light.green,light.blue,light.alpha,dark.red,dark.green,dark.blue,dark.alpha])
    case let p as NSParagraphStyle:
      self = .paragraph(p.alignment.rawValue,p.baseWritingDirection.rawValue,
        [p.firstLineHeadIndent,p.headIndent,p.tailIndent,p.paragraphSpacing,p.paragraphSpacingBefore,
         p.lineSpacing,p.lineHeightMultiple,p.minimumLineHeight,p.maximumLineHeight])
    case let a as NSTextAttachment:
      guard let bytes=a.contents ?? a.image?.pngData() else{return nil}
      self = .attachment(bytes,a.fileType,[a.bounds.minX,a.bounds.minY,a.bounds.width,a.bounds.height])
    case let url as URL:self = .url(url)
    case let s as String:self = .string(s)
    case let i as Int:self = .integer(i)
    case let n as NSNumber:self = .number(n.doubleValue)
    case let bytes as Data:self = .data(bytes)
    default:return nil
    }
  }
  func restored(_ allows:(Any.Type)->Bool)throws->Any{
    switch self{
    case let .font(size,design,weight,mono,italic) where allows(UIFont.self):
      return UIFont(design:Font.Design(rawValue:design) ?? .default,italic:italic,
                    pointSize:size,weight:Font.Weight(rawValue:weight) ?? .regular,mono:mono)
    case let .color(c) where c.count==8 && allows(UIColor.self):
      return UIColor(dynamicProvider:{traits in
        let i=traits.userInterfaceStyle == .dark ? 4:0
        return UIColor(red:c[i],green:c[i+1],blue:c[i+2],alpha:c[i+3])
      })
    case let .paragraph(alignment,writing,v) where v.count==9 && (allows(NSParagraphStyle.self) || allows(NSMutableParagraphStyle.self)):
      let p=NSMutableParagraphStyle()
      p.alignment=NSTextAlignment(rawValue:alignment) ?? .natural
      p.baseWritingDirection=NSWritingDirection(rawValue:writing) ?? .natural
      p.firstLineHeadIndent=v[0];p.headIndent=v[1];p.tailIndent=v[2]
      p.paragraphSpacing=v[3];p.paragraphSpacingBefore=v[4];p.lineSpacing=v[5]
      p.lineHeightMultiple=v[6];p.minimumLineHeight=v[7];p.maximumLineHeight=v[8]
      return p
    case let .attachment(bytes,type,v) where v.count==4 && allows(NSTextAttachment.self):
      let a=NSTextAttachment(data:bytes,ofType:type)
      a.bounds=CGRect(x:v[0],y:v[1],width:v[2],height:v[3])
      return a
    case let .integer(n) where allows(NSNumber.self):return n
    case let .number(n) where allows(NSNumber.self):return n
    case let .string(s) where allows(NSString.self):return s
    case let .url(url) where allows(NSURL.self):return url
    case let .data(bytes) where allows(NSData.self):return bytes
    default:throw CocoaError(.coderReadCorrupt)
    }
  }
}
private struct SavedEditor:Codable{
  struct Run:Codable{
    let length:Int
    let attributes:[String:SavedAttribute]
  }
  let format:String
  let string:String
  let runs:[Run]
}
extension NSKeyedArchiver{
  static func archivedData(withRootObject text:NSAttributedString,requiringSecureCoding:Bool)throws->Data{
    guard text.length<=1_048_576 else{throw CocoaError(.fileWriteOutOfSpace)}
    var runs=[SavedEditor.Run](),invalid=false
    text.enumerateAttributes(in:NSRange(location:0,length:text.length)){values,range,stop in
      if runs.count>=8192 || values.count>128{invalid=true;stop.pointee=true;return}
      var attrs=[String:SavedAttribute]()
      for (key,value) in values{
        guard let saved=SavedAttribute(value) else{invalid=true;stop.pointee=true;return}
        attrs[key.rawValue]=saved
      }
      runs.append(.init(length:range.length,attributes:attrs))
    }
    guard !invalid else{throw CocoaError(.coderInvalidValue)}
    let document=SavedEditor(format:"PocketSwift.RichText.1",string:text.string,runs:runs)
    let data=try JSONEncoder().encode(document)
    guard data.count<=8*1024*1024 else{throw CocoaError(.fileWriteOutOfSpace)}
    return data
  }
}
extension NSKeyedUnarchiver{
  static func unarchivedObject(ofClasses classes:[Any.Type],from data:Data)throws->Any?{
    func allows(_ type:Any.Type)->Bool{classes.contains{$0==type}}
    guard data.count<=8*1024*1024,allows(NSAttributedString.self)||allows(NSMutableAttributedString.self) else{
      throw CocoaError(.coderReadCorrupt)
    }
    let doc=try JSONDecoder().decode(SavedEditor.self,from:data)
    guard doc.format=="PocketSwift.RichText.1",doc.runs.count<=8192,doc.string.utf16.count<=1_048_576 else{throw CocoaError(.coderReadCorrupt)}
    let result=NSMutableAttributedString(string:doc.string)
    var at=0
    for run in doc.runs{
      guard run.length>0,run.length<=result.length-at,run.attributes.count<=128 else{throw CocoaError(.coderReadCorrupt)}
      var attrs=[NSAttributedString.Key:Any]()
      for (name,value) in run.attributes{attrs[NSAttributedString.Key(name)]=try value.restored(allows)}
      result.setAttributes(attrs,range:NSRange(location:at,length:run.length))
      at+=run.length
    }
    guard at==result.length else{throw CocoaError(.coderReadCorrupt)}
    return result
  }
}
