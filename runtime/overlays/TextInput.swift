#sourceLocation(file:"PocketSwift+TextInput.swift",line:1)
class UIInputView:UIView{
  enum Style{case `default`,keyboard}
  var allowsSelfSizing=false
  let inputViewStyle:Style
  init(frame:CGRect,inputViewStyle:Style){
    self.inputViewStyle=inputViewStyle
    super.init(frame:frame)
  }
}
struct UITextPosition{let offset:Int}
struct NSTextRange{let location,endLocation:Int}
struct NSTextLineFragment{
  let typographicBounds:CGRect,glyphOrigin:CGPoint
}
struct NSTextLayoutFragment{
  let rangeInElement:NSTextRange
  let layoutFragmentFrame:CGRect
  let textLineFragments:[NSTextLineFragment]
}
class NSTextContentManager{
  func offset(from start:Int,to end:Int)->Int{end-start}
}
// Supply logical paragraphs to UIKit decoration delegates. The browser
// performs the final glyph shaping, including IME and bidirectional runs.
final class NSTextLayoutManager{
  struct EnumerationOptions:OptionSet{
    let rawValue:UInt8
    static let ensuresLayout=Self(rawValue:1)
  }
  private weak var view:UITextView?
  // Anchor decorations to a paragraph, not to an estimated document y.
  // Glyph wrapping and the final line heights belong to the browser.
  private var fragments=[(start:Int,top:Double,height:Double)]()
  fileprivate func lineTop(at offset:Int)->CGFloat?{
    guard let last=fragments.last,last.start==offset else{return nil}
    return last.top
  }
  fileprivate func displayLayers(_ children:[UIView],_ inset:UIEdgeInsets,_ padding:CGFloat)->String{
    guard !fragments.isEmpty else{return ""}
    func index(_ y:Double)->Int{
      var lo=0,hi=fragments.count
      while lo<hi{
        let mid=(lo+hi)/2
        if fragments[mid].top<=y{lo=mid+1}else{hi=mid}
      }
      return max(0,lo-1)
    }
    var result=""
    for child in children where !child.isHidden && child.alpha>0{
      child.layoutIfNeeded()
      for layer in (child.layer.sublayers ?? []) where !layer.isHidden && !layer.frame.isEmpty{
        if result.utf8.count>128*1024{return result}
        let rect=layer.frame.offsetBy(dx:child.frame.minX-inset.left-padding,dy:child.frame.minY-inset.top)
        let first=index(rect.minY+0.5),last=index(rect.maxY-0.5)
        let base=fragments[first]
        var radius=layer.cornerRadius,ink=layer.backgroundColor
        var label=""
        if let shape=layer as? CAShapeLayer,let fill=shape.fillColor{
          if shape.path != nil{radius=min(rect.width,rect.height)/2}
          ink=fill
        }
        if let text=layer as? CATextLayer,let value=text.string as? String{
          let data=Data(value.prefix(128).utf8).base64EncodedString()
          label=" \(text.fontSize) \(text.alignmentMode) \(data)"
          ink=text.foregroundColor ?? UIColor.label
        }
        guard let ink else{continue}
        let stretch=rect.height>=base.height-0.5 && label.isEmpty ? 1:0
        result+="\(base.start) \(fragments[last].start) \(rect.minX) \(rect.minY-base.top) "
        result+="\(rect.width) \(rect.height) \(radius) \(stretch) \(ink.values)\(label);"
      }
    }
    return result
  }
  init(textView:UITextView){view=textView}
  var textContentManager:NSTextContentManager?=NSTextContentManager()
  var documentRange:NSTextRange{NSTextRange(location:0,endLocation:view?.textStorage.length ?? 0)}
  func invalidateLayout(for range:NSTextRange){view?.setNeedsLayout()}
  @discardableResult func enumerateTextLayoutFragments(from start:Int?,options:EnumerationOptions=[],
    using body:(NSTextLayoutFragment)->Bool)->Int?{
    guard let view else{return nil}
    let text=view.textStorage
    let available=max(1,view.bounds.width-view.textContainerInset.left-view.textContainerInset.right)
    var y=0.0,offset=0
    var layout=[(start:Int,top:Double,height:Double)]()
    for line in text.string.split(separator:"\n",omittingEmptySubsequences:false){
      guard offset<text.length else{break}
      let attrs=text.attributes(at:offset,effectiveRange:nil)
      let f=attrs[.font] as? UIFont ?? view.font ?? .systemFont(ofSize:17)
      let paragraph=attrs[.paragraphStyle] as? NSParagraphStyle
      let width=max(1,available-(paragraph?.headIndent ?? 0))
      let measure=SwiftUI.pocketTextWidth(String(line),f.pointSize,f.weight.pocketWeight,f.mono)
      let h=max(f.lineHeight*max(1,ceil(measure/width)),(attrs[.attachment] as? NSTextAttachment)?.bounds.height ?? 0)
      let next=min(text.length,offset+line.utf16.count+1)
      y+=paragraph?.paragraphSpacingBefore ?? 0
      let rect=CGRect(x:0,y:y,width:width,height:h)
      layout.append((offset,y,h))
      if next>(start ?? 0){
        let range=NSTextRange(location:offset,endLocation:next)
        let first=NSTextLineFragment(typographicBounds:CGRect(x:0,y:0,width:width,height:f.lineHeight),
          glyphOrigin:CGPoint(x:0,y:f.ascender))
        if !body(NSTextLayoutFragment(rangeInElement:range,layoutFragmentFrame:rect,textLineFragments:[first])){return offset}
      }
      y+=h+(paragraph?.paragraphSpacing ?? 0)
      offset=next
    }
    // The insertion point after a line break has no TextKit fragment,
    // but a delegate can still draw a marker using caretRect(for:).
    if text.length==0||text.string.hasSuffix("\n"){
      let f=view.typingAttributes[.font] as? UIFont ?? view.font ?? .systemFont(ofSize:17)
      layout.append((text.length,y,f.lineHeight))
    }
    fragments=layout
    return offset
  }
}
struct UITextRange{
  let start,end:UITextPosition
  var isEmpty:Bool{start.offset==end.offset}
  var range:NSRange{NSRange(location:start.offset,length:end.offset-start.offset)}
}
class NSTextContainer{
  var size:CGSize
  var lineFragmentPadding:CGFloat=5
  var widthTracksTextView=true,heightTracksTextView=false
  init(size:CGSize = .zero){self.size=size}
}
@MainActor @preconcurrency protocol UITextViewDelegate:UIScrollViewDelegate {
  func textViewShouldBeginEditing(_ view:UITextView)->Bool
  func textViewShouldEndEditing(_ view:UITextView)->Bool
  func textViewDidBeginEditing(_ view:UITextView)
  func textViewDidEndEditing(_ view:UITextView)
  func textViewDidChange(_ view:UITextView)
  func textViewDidChangeSelection(_ view:UITextView)
  func textView(_ view:UITextView,shouldChangeTextIn range:NSRange,replacementText:String)->Bool
}
extension UITextViewDelegate {
  func textViewShouldBeginEditing(_ view:UITextView)->Bool{true}
  func textViewShouldEndEditing(_ view:UITextView)->Bool{true}
  func textViewDidBeginEditing(_ view:UITextView){}
  func textViewDidEndEditing(_ view:UITextView){}
  func textViewDidChange(_ view:UITextView){}
  func textViewDidChangeSelection(_ view:UITextView){}
  func textView(_ view:UITextView,shouldChangeTextIn range:NSRange,replacementText:String)->Bool{true}
}
extension UIScrollViewDelegate{
  // Match the optional Objective-C callbacks. Taking a method reference
  // here can select this same getter and reenter it indefinitely.
  var textViewDidChange:((UITextView)->Void)?{
    guard let observer=self as? any UITextViewDelegate else{return nil}
    return {view in observer.textViewDidChange(view)}
  }
  var textViewDidChangeSelection:((UITextView)->Void)?{
    guard let observer=self as? any UITextViewDelegate else{return nil}
    return {view in observer.textViewDidChangeSelection(view)}
  }
}
@MainActor @preconcurrency class UITextView:UIScrollView,@preconcurrency UIKitControlRenderer {
  static let textDidChangeNotification=Notification.Name("UITextViewTextDidChangeNotification")
  static let textDidBeginEditingNotification=Notification.Name("UITextViewTextDidBeginEditingNotification")
  static let textDidEndEditingNotification=Notification.Name("UITextViewTextDidEndEditingNotification")
  private func notify(_ name:Notification.Name){
    SwiftUI.previewNotifications.send((ObjectIdentifier(NotificationCenter.default),Notification(name:name,object:self)))
  }
  private var observer:(any UITextViewDelegate)?{delegate as? any UITextViewDelegate}
  var isEditable=true,isSelectable=true,allowsEditingTextAttributes=false
  var autocorrectionType:UITextAutocorrectionType = .default
  var autocapitalizationType:UITextAutocapitalizationType = .sentences
  var smartQuotesType:UITextAutocorrectionType = .default
  var tintColor:UIColor?
  var smartDashesType:UITextAutocorrectionType = .default
  var smartInsertDeleteType:UITextAutocorrectionType = .default
  var adjustsFontForContentSizeCategory=false
  var returnKeyType:UIReturnKeyType = .default
  var textInputMode:UITextInputMode?{.init(primaryLanguage:SwiftUI.environmentValues.locale.identifier)}
  var keyCommands:[UIKeyCommand]?{nil}
  var isFindInteractionEnabled=false{didSet{if !isFindInteractionEnabled{navigator.dismissFindNavigator()}}}
  private lazy var navigator=UIFindInteraction(view:self)
  var findInteraction:UIFindInteraction?{isFindInteractionEnabled ? navigator:nil}
  var keyboardType:UIKeyboardType = .default
  var textAlignment:NSTextAlignment = .natural
  var inputAccessoryView:UIView?
  var inputView:UIView?
  var undoManager:UndoManager?=UndoManager()
  var font:UIFont?{didSet{typingAttributes[.font]=font}}
  var textColor:UIColor?{didSet{typingAttributes[.foregroundColor]=textColor}}
  var typingAttributes=[NSAttributedString.Key:Any]()
  var textContainerInset=UIEdgeInsets(top:8,left:0,bottom:8,right:0)
  nonisolated(unsafe) private(set) var textContainer:NSTextContainer
  let textStorage=NSTextStorage(string:"")
  lazy var textLayoutManager:NSTextLayoutManager?=NSTextLayoutManager(textView:self)
  private var revision=0
  private var attached=false
  private(set) var isFirstResponder=false
  private var selection=NSRange(location:0,length:0)
  var selectedRange:NSRange{
    get{clamp(selection)}
    set{selection=clamp(newValue)}
  }
  private func clamp(_ range:NSRange)->NSRange{
    let start=min(max(0,range.location),textStorage.length)
    return NSRange(location:start,length:min(max(0,range.length),textStorage.length-start))
  }
  var text:String!{
    get{textStorage.string}
    set{
      let s=newValue ?? ""
      if s==textStorage.string{return}
      attributedText=NSAttributedString(string:s,attributes:typingAttributes)
    }
  }
  var attributedText:NSAttributedString!{
    get{NSAttributedString(attributedString:textStorage)}
    set{
      textStorage.setAttributedString(newValue ?? NSAttributedString(string:""))
      selectedRange=selection
      setNeedsLayout()
    }
  }
  var hasText:Bool{textStorage.length>0}
  var beginningOfDocument:UITextPosition{UITextPosition(offset:0)}
  var endOfDocument:UITextPosition{UITextPosition(offset:textStorage.length)}
  func position(from base:UITextPosition,offset:Int)->UITextPosition?{
    guard offset >= -base.offset,offset<=textStorage.length-base.offset else{return nil}
    return UITextPosition(offset:base.offset+offset)
  }
  func offset(from start:UITextPosition,to end:UITextPosition)->Int{end.offset-start.offset}
  func textRange(from start:UITextPosition,to end:UITextPosition)->UITextRange?{
    guard start.offset>=0,end.offset<=textStorage.length,start.offset<=end.offset else{return nil}
    return UITextRange(start:start,end:end)
  }
  func text(in range:UITextRange)->String?{
    textStorage.attributedSubstring(from:clamp(range.range)).string
  }
  var selectedTextRange:UITextRange?{
    get{textRange(from:UITextPosition(offset:selectedRange.location),to:UITextPosition(offset:NSMaxRange(selectedRange)))}
    set{if let value=newValue{selectedRange=value.range}}
  }
  var markedTextRange:UITextRange?
  func setMarkedText(_ markedText:String?,selectedRange relative:NSRange){
    guard let target=markedTextRange ?? selectedTextRange else{return}
    let value=markedText ?? ""
    replace(target,withText:value)
    markedTextRange=textRange(from:target.start,to:UITextPosition(offset:target.start.offset+value.utf16.count))
    selectedRange=NSRange(location:target.start.offset+relative.location,length:relative.length)
  }
  func unmarkText(){markedTextRange=nil}
  func reloadInputViews(){setNeedsLayout()}
  init(frame:CGRect,textContainer:NSTextContainer?){
    self.textContainer=textContainer ?? NSTextContainer()
    super.init(frame:frame)
  }
  override convenience init(frame:CGRect = .zero){
    self.init(frame:frame,textContainer:nil)
  }
  required init?(coder:NSCoder){
    textContainer=NSTextContainer()
    super.init(frame:.zero)
  }
  @discardableResult func becomeFirstResponder()->Bool{
    if !isFirstResponder{
      guard observer?.textViewShouldBeginEditing(self) != false else{return false}
      isFirstResponder=true
      observer?.textViewDidBeginEditing(self)
      notify(Self.textDidBeginEditingNotification)
    }
    return true
  }
  @discardableResult func resignFirstResponder()->Bool{
    if isFirstResponder{
      guard observer?.textViewShouldEndEditing(self) != false else{return false}
      isFirstResponder=false
      observer?.textViewDidEndEditing(self)
      notify(Self.textDidEndEditingNotification)
    }
    return true
  }
  private func inform(){
    notify(Self.textDidChangeNotification)
    observer?.textViewDidChange(self)
    observer?.textViewDidChangeSelection(self)
  }
  // Store only the replaced runs. A long document does not need to be
  // cloned for each keystroke, including during an undo or redo.
  private func apply(_ range:NSRange,_ replacement:NSAttributedString,_ caret:NSRange){
    let old=textStorage.attributedSubstring(from:range)
    let prior=selectedRange
    let reverse=NSRange(location:range.location,length:replacement.length)
    undoManager?.registerUndo(withTarget:self){view in
      view.apply(view.clamp(reverse),old,prior)
      view.inform()
    }
    textStorage.replaceCharacters(in:range,with:replacement)
    selectedRange=caret
    setNeedsLayout()
  }
  func replace(_ range:UITextRange,withText value:String){
    let replacement=NSAttributedString(string:value,attributes:typingAttributes)
    let target=clamp(range.range)
    apply(target,replacement,NSRange(location:target.location+replacement.length,length:0))
  }
  func insertText(_ string:String){
    guard let range=selectedTextRange,isEditable else{return}
    replace(range,withText:string)
    inform()
  }
  func deleteBackward(){
    guard isEditable else{return}
    var range=selectedRange
    if range.length==0,range.location>0{
      range=(textStorage.string as NSString).rangeOfComposedCharacterSequence(at:range.location-1)
    }
    guard range.length>0 else{return}
    // Preserve the insertion point, not a temporary selection covering
    // the deleted grapheme, for the inverse operation.
    apply(range,NSAttributedString(string:""),NSRange(location:range.location,length:0))
    inform()
  }
  private func toggle(_ trait:UIFontDescriptor.SymbolicTraits){
    guard allowsEditingTextAttributes else{return}
    let font=typingAttributes[.font] as? UIFont ?? self.font ?? .systemFont(ofSize:17)
    let descriptor=font.fontDescriptor
    if let next=descriptor.withSymbolicTraits(descriptor.symbolicTraits.symmetricDifference(trait)){
      style(.font,UIFont(descriptor:next,size:font.pointSize))
    }
  }
  private func style(_ key:NSAttributedString.Key,_ value:Any){
    typingAttributes[key]=value
    if selectedRange.length>0{
      let changed=NSMutableAttributedString(attributedString:textStorage.attributedSubstring(from:selectedRange))
      changed.addAttribute(key,value:value,range:NSRange(location:0,length:changed.length))
      apply(selectedRange,changed,selectedRange)
      inform()
    }
  }
  func toggleBoldface(_ sender:Any?){toggle(.traitBold)}
  func toggleItalics(_ sender:Any?){toggle(.traitItalic)}
  func toggleUnderline(_ sender:Any?){
    guard allowsEditingTextAttributes else{return}
    style(.underlineStyle,(typingAttributes[.underlineStyle] as? Int ?? 0)==0 ? 1:0)
  }
  private func userEdit(_ event:Event){
    guard isEditable else{return}
    let newText=SwiftUI.inputText
    let before=textStorage.string
    if event.velocity.height != 0{
      let action=Int(event.velocity.height)
      var target=selectedRange
      if target.length==0,action != 1{
        let index=target.location-(action==2 ? 1:0)
        if index>=0 && index<textStorage.length{
          target=(before as NSString).rangeOfComposedCharacterSequence(at:index)
        }else if action==3{return}
      }
      guard observer?.textView(self,shouldChangeTextIn:target,replacementText:newText) != false else{return}
      if action==1{insertText(newText)}
      else if action==2{deleteBackward()}
      else{apply(target,NSAttributedString(string:""),NSRange(location:target.location,length:0));inform()}
      return
    }
    if before==newText{return}
    let old=Array(before.utf16),new=Array(newText.utf16)
    let shorter=min(old.count,new.count)
    // Prefer the location of the DOM selection in a repeated substring.
    var first=0,last=0
    let expected=min(shorter,Int(max(0,event.velocity.width)))
    while first<expected,old[first]==new[first]{first+=1}
    while last<shorter-first,old[old.count-1-last]==new[new.count-1-last]{last+=1}
    while first<shorter-last,old[first]==new[first]{first+=1}
    func low(_ u:UInt16)->Bool{(0xdc00...0xdfff).contains(u)}
    if first>0,first<shorter,low(old[first]){first-=1}
    if last>0,low(old[old.count-last]){last-=1}
    let range=NSRange(location:first,length:old.count-first-last)
    let insertion=String(decoding:new[first..<(new.count-last)],as:UTF16.self)
    guard observer?.textView(self,shouldChangeTextIn:range,replacementText:insertion) != false else{return}
    if !insertion.isEmpty && range==selectedRange{
      insertText(insertion)
      return
    }
    if insertion.isEmpty && NSMaxRange(range)==NSMaxRange(selectedRange) &&
        (range==selectedRange || (selectedRange.length==0 && range.length>0 &&
         (before as NSString).rangeOfComposedCharacterSequence(at:range.location)==range)){
      deleteBackward()
      return
    }
    let caret=NSRange(location:Int(event.x),length:Int(event.y))
    let run=NSAttributedString(string:insertion,attributes:typingAttributes)
    apply(range,run,caret)
    inform()
  }
  private func receive(_ event:Event){
    if event.phase==33{
      frame.size=CGSize(width:event.x,height:event.y)
      contentSize=CGSize(width:event.startX,height:event.startY)
      textContainer.size=bounds.size
      setNeedsLayout()
      return
    }
    if event.phase==3{scrolled(event);return}
    revision=Int(event.startX)
    switch event.phase{
    case 1:userEdit(event)
    case 15:
      if event.x != 0{becomeFirstResponder()}else{resignFirstResponder()}
    case 31:
      let range=clamp(NSRange(location:Int(event.x),length:Int(event.y)))
      if isSelectable,range != selection{
        selectedRange=range
        if textStorage.length>0{
          let i=min(textStorage.length-1,max(0,range.location-(range.length>0 ? 0:1)))
          typingAttributes=textStorage.attributes(at:i,effectiveRange:nil)
          typingAttributes[.attachment]=nil
        }
        observer?.textViewDidChangeSelection(self)
      }
    case 32:
      switch Int(event.x){
      case 1:toggleBoldface(nil)
      case 2:toggleItalics(nil)
      case 3:toggleUnderline(nil)
      case 4:undoManager?.undo()
      case 5:undoManager?.redo()
      case 6:if let command=shiftReturn{command.action(command)}
      case 7:findInteraction?.presentFindNavigator(showingReplace:isEditable)
      default:break
      }
    default:break
    }
  }
  private var baseFont:UIFont{font ?? typingAttributes[.font] as? UIFont ?? .systemFont(ofSize:17)}
  private var shiftReturn:UIKeyCommand?{
    keyCommands?.first{$0.input=="\r"&&$0.modifierFlags == .shift}
  }
  func caretRect(for position:UITextPosition)->CGRect{
    let p=clamp(NSRange(location:position.offset,length:0))
    let prior=(textStorage.string as NSString).substring(to:p.location).split(separator:"\n",omittingEmptySubsequences:false)
    let x=SwiftUI.pocketTextWidth(String(prior.last ?? ""),baseFont.pointSize,baseFont.weight.pocketWeight,baseFont.mono)
    let y=textLayoutManager?.lineTop(at:p.location) ?? Double(max(0,prior.count-1))*baseFont.lineHeight
    return CGRect(x:x+textContainerInset.left,y:y+textContainerInset.top,
                  width:2,height:baseFont.lineHeight)
  }
  func scrollRangeToVisible(_ range:NSRange){
    scrollRectToVisible(caretRect(for:UITextPosition(offset:clamp(range).location)),animated:false)
  }
  override func sizeThatFits(_ size:CGSize)->CGSize{MainActor.assumeIsolated{fit(size)}}
  private func fit(_ size:CGSize)->CGSize{
    let pad=textContainerInset
    let available=max(1,size.width-pad.left-pad.right-2*textContainer.lineFragmentPadding)
    let style=baseFont
    var height=pad.top+pad.bottom
    for line in textStorage.string.split(separator:"\n",omittingEmptySubsequences:false){
      let width=SwiftUI.pocketTextWidth(String(line),style.pointSize,style.weight.pocketWeight,style.mono)
      height+=max(1,ceil(width/available))*style.lineHeight
    }
    return CGSize(width:size.width,height:min(size.height,max(height,style.lineHeight)))
  }
  private func field()->PocketElement{
    if !attached{attached=true;didMoveToWindow();setNeedsLayout()}
    layoutIfNeeded()
    let pad=textContainerInset,extra=textContainer.lineFragmentPadding
    let caret=selectedRange,style=baseFont
    var flags=(isFirstResponder ? 1:0)|(isEditable ? 2:0)|(isSelectable ? 4:0)|(isScrollEnabled ? 8:0)|(allowsEditingTextAttributes ? 16:0)
    if shiftReturn != nil{flags|=32}
    if isFindInteractionEnabled{
      flags|=64
      if navigator.isFindNavigatorVisible{flags &= ~1}
    }
    var info="textView \(revision) \(flags) \(caret.location) \(caret.length) \(pad.top) \(pad.right+extra) \(pad.bottom) \(pad.left+extra)"
    info+=" \(style.pointSize) \(style.weight.rawValue) \((textColor ?? .label).values) \(textAlignment.rawValue)"
    let prompt=accessibilityHint ?? subviews.compactMap{($0 as? UILabel)?.text}.first ?? ""
    let label=accessibilityLabel ?? ""
    var runs=""
    textStorage.enumerateAttributes(in:NSRange(location:0,length:textStorage.length)){attrs,range,stop in
      if runs.utf8.count>256*1024{stop.pointee=true;return}
      let f=attrs[.font] as? UIFont ?? style
      let paragraph=attrs[.paragraphStyle] as? NSParagraphStyle
      let linked=attrs[.link] != nil
      let color=attrs[.foregroundColor] as? UIColor ?? (linked ? UIColor.systemBlue:self.textColor ?? .label)
      let underline=(attrs[.underlineStyle] as? Int ?? 0) != 0 || linked
      let strike=(attrs[.strikethroughStyle] as? Int ?? 0) != 0
      let traits=(f.italic ? 1:0)|(f.mono ? 2:0)|(underline ? 4:0)|(strike ? 8:0)
      let align=paragraph?.alignment ?? self.textAlignment
      let background=attrs[.backgroundColor] as? UIColor ?? .clear
      runs+="\(range.length) \(f.pointSize) \(f.weight.rawValue) \(traits) \(color.values) \(align.rawValue)"
      runs+=" \(paragraph?.headIndent ?? 0) \(paragraph?.paragraphSpacingBefore ?? 0) \(paragraph?.paragraphSpacing ?? 0) \(background.values)"
      if let attachment=attrs[.attachment] as? NSTextAttachment,let image=attachment.image{
        let size=attachment.bounds.isEmpty ? image.size:attachment.bounds.size
        runs+=" \(image.token) \(size.width) \(size.height)"
      }
      runs+=";"
    }
    func clean(_ value:String)->String{String(value.map{$0=="\0" ? "�":$0})}
    let layers=textLayoutManager?.displayLayers(subviews,pad,extra) ?? ""
    let header=info+"\0"+clean(prompt)+"\0"+clean(label)
    let payload=header+"\0"+runs+"\0"+layers+"\0"+textStorage.string
    return PocketElement(.effect,payload,nil){[weak self] e in self?.receive(e)}
  }
  override func content()->PocketElement?{MainActor.assumeIsolated{field()}}
  func controlPreview()->PocketElement{
    let editor=field()
    if let find=findInteraction,find.isFindNavigatorVisible{
      return PocketElement(.effect,"inputGroup",Group([editor,find.controls()]))
    }
    if let bar=inputAccessoryView,isFirstResponder{
      let child=bar.subviews.first?.content() ?? bar.preview()
      let height=max(40,bar.bounds.height)
      return PocketElement(.effect,"inputGroup",Group([editor,PocketElement(.effect,"inputAccessory",child.frame(height:height))]))
    }
    return PocketElement(.effect,"inputGroup",Group([editor]))
  }
}

struct UIKeyModifierFlags:OptionSet{
  let rawValue:UInt
  static let shift=Self(rawValue:1<<17)
  static let control=Self(rawValue:1<<18)
  static let alternate=Self(rawValue:1<<19)
  static let command=Self(rawValue:1<<20)
}
final class UIKeyCommand{
  let input:String?
  let modifierFlags:UIKeyModifierFlags
  var wantsPriorityOverSystemBehavior=false
  let action:(UIKeyCommand)->Void
  init(input:String?,modifierFlags:UIKeyModifierFlags,action:@escaping(UIKeyCommand)->Void){
    self.input=input
    self.modifierFlags=modifierFlags
    self.action=action
  }
}

// Search the original UTF-16 storage, including text that isn't on screen.
// The normal replacement path owns the undo step and delegate callbacks.
@MainActor @preconcurrency final class UIFindInteraction{
  private weak var view:UITextView?
  private var query="",replacement="",status=""
  private var canReplace=false
  private(set) var isFindNavigatorVisible=false
  init(view:UITextView){self.view=view}
  func presentFindNavigator(showingReplace:Bool){
    isFindNavigatorVisible=true
    canReplace=showingReplace && view?.isEditable==true
    status=""
    view?.setNeedsLayout()
  }
  func dismissFindNavigator(){
    isFindNavigatorVisible=false
    view?.setNeedsLayout()
  }
  private func lookup(from start:Int){
    guard let view,!query.isEmpty else{status="";return}
    let text=view.textStorage.string as NSString
    let from=max(0,min(text.length,start))
    var range=text.range(of:query,options:.caseInsensitive,range:NSRange(location:from,length:text.length-from))
    if range.location==NSNotFound,from>0{range=text.range(of:query,options:.caseInsensitive)}
    if range.location==NSNotFound{status="No match";return}
    status="Found"
    view.selectedRange=range
    view.scrollRangeToVisible(range)
  }
  private func replace(){
    guard let view,canReplace,!query.isEmpty else{return}
    let range=view.selectedRange
    let current=view.textStorage.attributedSubstring(from:range).string
    guard current.caseInsensitiveCompare(query) == .orderedSame else{lookup(from:0);return}
    view.replaceMatch(range,replacement)
    lookup(from:NSMaxRange(view.selectedRange))
  }
  func controls()->PocketElement{
    let term=Binding<String>(get:{self.query},set:{self.query=$0;self.lookup(from:0)})
    let value=Binding<String>(get:{self.replacement},set:{self.replacement=$0})
    return VStack(spacing:8){
      HStack{
        TextField("Find",text:term)
        if !status.isEmpty{Text(status).font(.caption)}
        Button("Next"){self.lookup(from:self.view.map{NSMaxRange($0.selectedRange)} ?? 0)}
        Button("Done",action:dismissFindNavigator)
      }
      if canReplace{HStack{
        TextField("Replace with",text:value)
        Button("Replace",action:replace)
      }}
    }.padding(10)
  }
}
extension UITextView{
  fileprivate func replaceMatch(_ range:NSRange,_ value:String){
    guard isEditable,observer?.textView(self,shouldChangeTextIn:range,replacementText:value) != false else{return}
    let text=NSAttributedString(string:value,attributes:typingAttributes)
    apply(range,text,NSRange(location:range.location+text.length,length:0))
    inform()
  }
}
