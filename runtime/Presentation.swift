struct DismissAction {
  let action: (() -> Void)?
  func callAsFunction() { action?() }
}
struct PresentationMode {
  let action:DismissAction
  var isPresented:Bool { action.action != nil }
  func dismiss() {action()}
}
extension EnvironmentValues {
  var presentationMode:Binding<PresentationMode> { .constant(PresentationMode(action:dismiss)) }
  var isPresented:Bool {dismiss.action != nil}
}
enum AccessibilityAdjustmentDirection {case increment,decrement}
enum PresentationSizing {case page,form,fitted,automatic}
enum PresentationDetent:Hashable {
  case medium,large,height(CGFloat),fraction(CGFloat)
}
extension View {
  func presentationBackground(_ color:Color)->PocketElement {
    PocketElement(.effect,"presentationBackground "+color.rawValue,self)
  }
  func presentationCornerRadius(_ radius:CGFloat?)->PocketElement{
    PocketElement(.effect,"sheetRadius "+(radius.map{String(max(0,$0))} ?? ""),self)
  }
  func presentationSizing(_ sizing:PresentationSizing)->PocketElement{
    PocketElement(.effect,"sheetSizing \(sizing)",self)
  }
  func statusBar(hidden:Bool)->PocketElement {
    PocketElement(.effect,hidden ? "statusBar hidden":"statusBar visible",self)
  }
  func statusBarHidden(_ hidden:Bool=true)->PocketElement{statusBar(hidden:hidden)}
  func presentationDetents(_ detents:Set<PresentationDetent>) -> PocketElement {
    let values=detents.map{detent->String in
      switch detent {
      case .medium:return "50%"
      case .large:return "100%"
      case .height(let h):return "\(max(0,h))px"
      case .fraction(let f):return "\(min(1,max(0,f))*100)%"
      }
    }
    return PocketElement(.effect,"detents "+values.sorted().joined(separator:" "),self)
  }
}
// A choice closes its transient UI in the same Swift transaction as the
// action. The button can then present another dialog or dismiss its page.
private(set) var dismissChoice: (() -> Void)?
private func withChoice(_ close: @escaping () -> Void, _ work: () -> Void) {
  let outer = dismissChoice
  dismissChoice = {
    close()
    outer?()
  }
  defer { dismissChoice = outer }
  work()
}

private final class DismissPolicy {
  var disabled = false
  var hasControl = false
}
private var sheetPolicy: DismissPolicy?
private struct InteractiveDismiss: Primitive {
  let view: any View
  let disabled: Bool
  func emit(_ parent: UInt32, _ key: UInt64) {
    if visibleBranch && disabled { sheetPolicy?.disabled = true }
    view.emit(parent,key)
  }
}
private struct SheetBody: Primitive {
  let allowClose: Bool
  let content: Group
  let policy: DismissPolicy
  let dismiss: () -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let previous = sheetPolicy
    sheetPolicy = policy
    defer { sheetPolicy = previous }
    withEditScope(path(key,0xeda1)) {
      content.emit(parent,path(key,0))
      if environmentValues.editMode?.wrappedValue.isEditing == true { policy.hasControl=true }
    }
    // The browser provides a close button for simple sheets that otherwise
    // rely on the system drag gesture. Respect a custom confirmation flow.
    if allowClose && !policy.disabled && !policy.hasControl {
      let close = HStack { Spacer(); Button("Done",action:dismiss) }
      PocketElement(.effect,"sheetClose",close).emit(parent,path(key,1))
    }
  }
}
private struct Presentation: Primitive {
  let style: String
  let content: Group
  let dismiss: () -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    // A presentation belongs to the window, even when its binding is in a
    // clipped row, a transformed card or a scroll view. Keep the presenter's
    // Swift environment and identity, but mount outside its layout subtree.
    guard visibleBranch else { return }
    if style == "alert" {
      withChoice(dismiss) {
        PocketElement(.sheet, style, content) { _ in dismiss() }.emit(0, key)
      }
      return
    }
    let action = DismissAction(action: dismiss)
    withDismissal(action) {
      let policy = DismissPolicy()
      let body = SheetBody(allowClose:style == "sheet",content:content,policy:policy,dismiss:dismiss)
      PocketElement(.sheet, style, body) { _ in if !policy.disabled { dismiss() } }.emit(0, key)
    }
  }
}
enum ButtonRole { case cancel, destructive, confirm, close }
// UIKit presentations also live at the window root. Close a choice before
// invoking its action so the handler can immediately present a picker.
func emitPresentedControllers(){
  for controller in presentations{
    let key=path(0xf000_0000_0000_0100,controller.presentationIdentity)
    let close={controller.dismiss(animated:true)}
    if let alert=controller as? UIAlertController{
      let panel=Group{
        if let title=alert.title {Text(title).font(.headline)}
        if let message=alert.message {Text(message)}
        for field in alert.textFields ?? []{
          field.preview().textFieldStyle(.roundedBorder)
        }
        for action in alert.actions{
          Button(action.title ?? "",role:action.style == .cancel ? .cancel : action.style == .destructive ? .destructive:nil){
            close()
            action.perform()
          }.disabled(!action.isEnabled)
        }
      }
      let style=alert.preferredStyle == .alert ? "alert":"confirmation"
      PocketElement(.sheet,style,panel){_ in
        close()
        alert.actions.first{$0.style == .cancel}?.perform()
      }.emit(0,key)
    }else{
      let full=controller.modalPresentationStyle == .fullScreen || controller.modalPresentationStyle == .overFullScreen
      withDismissal(DismissAction(action:close)){
        Presentation(style:full ? "full":"sheet",content:Group([controller.preview()]),dismiss:close).emit(0,key)
      }
    }
  }
}
struct SheetDismissButton:Primitive{
  let title:String
  let action:()->Void
  func emit(_ parent:UInt32,_ key:UInt64){
    if visibleBranch && dismissChoice==nil{sheetPolicy?.hasControl=true}
    Button(title,action:action).emit(parent,key)
  }
}
private struct RoleButton: Primitive {
  let role: ButtonRole
  let action: () -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    if visibleBranch && dismissChoice == nil { sheetPolicy?.hasControl = true }
    let title = role == .confirm ? "Done" : role == .close ? "Close" : role == .destructive ? "Delete" : "Cancel"
    Button(title,role:role,action:action).emit(parent,key)
  }
}
func Button(role: ButtonRole, action: @escaping () -> Void) -> some View {
  RoleButton(role:role,action:action)
}

struct Alert {
  struct Button {
    fileprivate let label: PocketElement
    fileprivate let role: ButtonRole?
    fileprivate let action: (() -> Void)?
    static func `default`(_ label: PocketElement, action: (() -> Void)? = nil) -> Self {
      Self(label: label, role: nil, action: action)
    }
    static func cancel(_ label: PocketElement = Text("Cancel"), action: (() -> Void)? = nil) -> Self {
      Self(label: label, role: .cancel, action: action)
    }
    static func cancel(_ action:@escaping ()->Void)->Self{
      Self(label:Text("Cancel"),role:.cancel,action:action)
    }
    static func destructive(_ label: PocketElement, action: (() -> Void)? = nil) -> Self {
      Self(label: label, role: .destructive, action: action)
    }
  }
  fileprivate let title: PocketElement
  fileprivate let message: PocketElement?
  fileprivate let buttons: [Button]
  init(title: PocketElement, message: PocketElement? = nil, dismissButton: Button? = nil) {
    self.title = title
    self.message = message
    buttons = [dismissButton ?? .default(Text("OK"))]
  }
  init(title: PocketElement, message: PocketElement? = nil, primaryButton: Button, secondaryButton: Button) {
    self.title = title
    self.message = message
    buttons = [primaryButton, secondaryButton]
  }
}
struct ActionSheet {
  typealias Button = Alert.Button
  let title: PocketElement
  let message: PocketElement?
  let buttons: [Button]
  init(title:PocketElement,message:PocketElement?=nil,buttons:[Button]){
    self.title=title
    self.message=message
    self.buttons=buttons
  }
}
extension View {
  func actionSheet(isPresented:Binding<Bool>,content:()->ActionSheet)->Confirmation{
    guard isPresented.wrappedValue else{return Confirmation(view:self,isPresented:isPresented)}
    let sheet=content()
    let panel=Group {
      sheet.title.font(.headline)
      if let message=sheet.message { message.font(.subheadline).foregroundStyle(.secondary) }
      for button in sheet.buttons {
        Button(role:button.role,action:{button.action?()}){button.label}
      }
    }
    return Confirmation(view:self,isPresented:isPresented,content:panel)
  }
  func actionSheet<T:Identifiable>(item:Binding<T?>,content:(T)->ActionSheet)->some View{
    let value=item.wrappedValue
    let open=Binding<Bool>(get:{value != nil},set:{if !$0{item.wrappedValue=nil}})
    return actionSheet(isPresented:open){content(value!)}
  }
  func alert<Item:Identifiable>(item:Binding<Item?>,content:(Item)->Alert)->Group{
    guard let value=item.wrappedValue else{return Group([self])}
    let open=Binding<Bool>(get:{item.wrappedValue != nil},set:{if !$0{item.wrappedValue=nil}})
    return alert(isPresented:open){content(value)}
  }
  func alert(isPresented: Binding<Bool>, content: () -> Alert) -> Group {
    guard isPresented.wrappedValue else { return Group([self]) }
    let alert = content()
    let panel = Group {
      alert.title.font(.headline)
      if let message = alert.message { message }
      for button in alert.buttons {
        Button(role: button.role, action: { button.action?() }) { button.label }
      }
    }
    return Group([self, Presentation(style: "alert", content: panel) { isPresented.wrappedValue = false }])
  }
}
private func withRole(_ label: PocketElement, _ role: ButtonRole?) -> PocketElement {
  switch role {
  case .destructive: return label.tint(.red)
  case .cancel: return PocketElement(.buttonStyle, "cancel", label.bold())
  case .confirm: return PocketElement(.buttonStyle, "confirm", label.bold())
  default: return label
  }
}
func Button(_ title: String, role: ButtonRole?, action: @escaping () -> Void) -> PocketElement {
  withRole(Button(title, action: action), role)
}
func Button(_ title: String, systemImage: String, role: ButtonRole?, action: @escaping () -> Void)
  -> PocketElement
{
  withRole(Button(title, systemImage: systemImage, action: action), role)
}
func Button(role: ButtonRole?, action: @escaping () -> Void, @ViewBuilder label: () -> Group)
  -> PocketElement
{
  withRole(Button(action: action, label: label), role)
}
extension View {
  func interactiveDismissDisabled(_ disabled: Bool = true) -> some View {
    InteractiveDismiss(view:self,disabled:disabled)
  }
  func sheet(
    isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: () -> Group
  ) -> Group {
    guard isPresented.wrappedValue else { return Group([self]) }
    let panel = Presentation(style: "sheet", content: content()) {
      isPresented.wrappedValue = false
    }
    return Group([self, panel.onDisappear { onDismiss?() }])
  }
  @_disfavoredOverload func sheet<Content:View>(
    isPresented:Binding<Bool>,onDismiss:(()->Void)?=nil,content:()->Content
  )->Group{
    sheet(isPresented:isPresented,onDismiss:onDismiss,content:{Group([content()])})
  }
  func sheet<T: Identifiable>(
    item: Binding<T?>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: (T) -> Group
  ) -> Group {
    guard let value = item.wrappedValue else { return Group([self]) }
    let panel = Presentation(style: "sheet", content: content(value)) { item.wrappedValue = nil }
    return Group([self, panel.id(value.id).onDisappear { onDismiss?() }])
  }
  func fullScreenCover(
    isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil, @ViewBuilder content: () -> Group
  ) -> Group {
    guard isPresented.wrappedValue else { return Group([self]) }
    let panel = Presentation(style: "full", content: content()) { isPresented.wrappedValue = false }
    return Group([self, panel.onDisappear { onDismiss?() }])
  }
  func fullScreenCover<T:Identifiable>(item:Binding<T?>,onDismiss:(()->Void)?=nil,
                                      @ViewBuilder content:(T)->Group)->Group{
    guard let value=item.wrappedValue else{return Group([self])}
    let panel=Presentation(style:"full",content:content(value)){item.wrappedValue=nil}
    return Group([self,panel.id(value.id).onDisappear{onDismiss?()}])
  }
  func alert<T>(_ title:String,isPresented:Binding<Bool>,presenting data:T?,
    @ViewBuilder actions:(T)->Group,@ViewBuilder message:(T)->Group={_ in Group([])}) ->Group {
    guard let data else{return Group([self])}
    return alert(title,isPresented:isPresented){actions(data)} message:{message(data)}
  }
  func alert(
    _ title: String, isPresented: Binding<Bool>, @ViewBuilder actions: () -> Group,
    @ViewBuilder message: () -> Group = { Group([]) }
  ) -> Group {
    guard isPresented.wrappedValue else { return Group([self]) }
    let buttons = actions()
    let close = { isPresented.wrappedValue = false }
    let content = Group([
      Text(title).font(.headline), message(),
      buttons.children.isEmpty ? Group([Button("OK", action: close)]) : buttons,
    ])
    return Group([self, Presentation(style: "alert", content: content, dismiss: close)])
  }
}

enum Visibility { case automatic, visible, hidden }

private var reviewRequested = false
enum SKStoreReviewController {
  static func requestReview(){RequestReviewAction()()}
  static func requestReview(in scene:AnyObject){requestReview()}
}
struct RequestReviewAction {
  func callAsFunction() { reviewRequested = true }
}
extension EnvironmentValues {
  var requestReview: RequestReviewAction { RequestReviewAction() }
}
func emitReviewRequest() {
  guard reviewRequested else { return }
  let active = Binding(get:{reviewRequested},set:{reviewRequested=$0})
  EmptyView().alert("Review requested", isPresented: active) {
    Button("Close") { reviewRequested=false }
  } message: {
    Text("Local preview only. No rating or review will be sent to the App Store.")
  }.emit(0,0xf000_0000_0000_4952)
}
struct Confirmation: Primitive {
  let view: any View
  let isPresented: Binding<Bool>
  var content: Group?

  func emit(_ parent: UInt32, _ key: UInt64) {
    // The source view stays mounted across presentations. Its frame is
    // also the anchor when there is space to show the actions beside it.
    let name = String(key)
    PocketElement(.dialogAnchor, name, view).emit(parent, key)
    guard let content, visibleBranch else { return }
    let close = { isPresented.wrappedValue = false }
    withChoice(close) {
      PocketElement(.sheet, "confirmation " + name, content) { _ in close() }.emit(0, path(key, 3))
    }
  }
}
private func includesCancel(_ content: any View) -> Bool {
  if let group = content as? Group { return group.children.contains(where: includesCancel) }
  if let element = content as? PocketElement {
    if element.kind == .buttonStyle && element.value == "cancel" { return true }
    if let child = element.children { return includesCancel(child) }
  }
  return false
}
extension View {
  func confirmationDialog(
    _ title: String, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic,
    @ViewBuilder actions: () -> Group, @ViewBuilder message: () -> Group = { Group([]) }
  ) -> Confirmation {
    confirmationDialog(Text(title),isPresented:isPresented,titleVisibility:titleVisibility,
      actions:actions,message:message)
  }
  func confirmationDialog(
    _ title: Text, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic,
    @ViewBuilder actions: () -> Group, @ViewBuilder message: () -> Group = { Group([]) }
  ) -> Confirmation {
    guard isPresented.wrappedValue else {
      return Confirmation(view: self, isPresented: isPresented)
    }
    let buttons = actions()
    let content = Group {
      if titleVisibility != .hidden && !title.value.isEmpty { title.font(.headline) }
      let explanation = message()
      if !explanation.children.isEmpty {
        explanation.font(.subheadline).foregroundStyle(.secondary)
      }
      buttons
      if !includesCancel(buttons) { Button("Cancel", role: .cancel) {} }
    }
    return Confirmation(view: self, isPresented: isPresented, content: content)
  }
  func confirmationDialog<T>(
    _ title:String,item:Binding<T?>,titleVisibility:Visibility = .automatic,
    @ViewBuilder actions:(T)->Group,@ViewBuilder message:(T)->Group={_ in Group([])}
  )->Confirmation{
    let open=Binding<Bool>(get:{item.wrappedValue != nil},set:{if !$0{item.wrappedValue=nil}})
    return confirmationDialog(title,isPresented:open,titleVisibility:titleVisibility,
      presenting:item.wrappedValue,actions:actions,message:message)
  }
  func confirmationDialog<T>(
    _ title: String, isPresented: Binding<Bool>, titleVisibility: Visibility = .automatic,
    presenting data: T?,
    @ViewBuilder actions: (T) -> Group, @ViewBuilder message: (T) -> Group = { _ in Group([]) }
  ) -> Confirmation {
    guard let data else { return Confirmation(view: self, isPresented: isPresented) }
    return confirmationDialog(title, isPresented: isPresented, titleVisibility: titleVisibility) {
      actions(data)
    } message: {
      message(data)
    }
  }
}

struct Menu: Primitive {
  @State private var open = false
  private var identity:AnyHashable?
  private let label: Group
  private let choices: Group
  private var primary:(()->Void)?
  init(_ configuration:MenuStyleConfiguration){self=configuration.menu}
  init(_ title:String,@ViewBuilder content:()->Group,primaryAction:@escaping()->Void){
    self.init(title,content:content)
    primary=primaryAction
  }
  init(@ViewBuilder content:()->Group,@ViewBuilder label:()->Group,primaryAction:@escaping()->Void){
    self.init(content:content,label:label)
    primary=primaryAction
  }
  init(_ title: String, @ViewBuilder content: () -> Group) {
    label = Group([Text(title)])
    choices = content()
  }
  init(_ title: String, systemImage: String, @ViewBuilder content: () -> Group) {
    label = Group([Label(title, systemImage: systemImage)])
    choices = content()
  }
  init(@ViewBuilder content: () -> Group, @ViewBuilder label: () -> Group) {
    self.label = label()
    choices = content()
  }
  // The presentation belongs to the toolbar/list slot. A new explicit ID
  // refreshes the trigger and its choices while the menu stays open.
  func id<T:Hashable>(_ value:T)->Group{
    var copy=self
    copy.identity=AnyHashable(value)
    return Group([copy])
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let render=menuRenderer {
      menuRenderer=nil
      defer{menuRenderer=render}
      render(MenuStyleConfiguration(menu:self)).emit(parent,path(key,0x1611))
      return
    }
    _open.attach(path(key, 1))
    if !visibleBranch { open = false }
    let name=String(key)
    func identified(_ content:Group)->Group{
      guard let identity else{return content}
      return Group([content],keys:[scrollIndex(identity)],scrollIDs:false)
    }
    let trigger=PocketElement(.menu, name+(primary == nil ? "":" primary"), identified(label)) { event in
      if let primary,event.phase==1{primary()}else{open.toggle()}
    }
    if let identity,inScrollReader{
      scrollItem(scrollIndex(identity),trigger,identity).emit(parent,key)
    }else{trigger.emit(parent,key)}
    guard open else { return }
    let close = { open = false }
    withChoice(close) {
      // An overlay belongs to the device, even if its trigger scrolls in
      // a clipped list, lives in a toolbar or opens a second menu.
      PocketElement(.sheet, "menu " + name, identified(choices)) { _ in close() }.emit(0, path(key, 2))
    }
  }
}

private struct ContextActions:Primitive {
  let content:any View
  let choices:Group
  @State private var open=false
  init(content:any View,choices:Group){self.content=content;self.choices=choices}
  func emit(_ parent:UInt32,_ key:UInt64) {
    _open.attach(path(key,1))
    if !visibleBranch{open=false}
    let name=String(key)
    PocketElement(.effect,"contextMenu "+name,content){_ in open=true}.emit(parent,key)
    guard open else{return}
    let close={open=false}
    withChoice(close){
      PocketElement(.sheet,"menu "+name,choices){_ in close()}.emit(0,path(key,2))
    }
  }
}
extension View {
  func contextMenu(@ViewBuilder menuItems:()->Group)->some View {
    ContextActions(content:self,choices:menuItems())
  }
  func contextMenu(@ViewBuilder menuItems:()->Group,@ViewBuilder preview:()->Group)->some View {
    let accessible=self as? ContextActions
    let items=Group([PocketElement(.effect,"menuPreview",preview()),menuItems()])
    return ContextActions(content:accessible?.content ?? self,choices:items)
  }
}

enum PresentationAdaptation { case automatic,none,popover,sheet,fullScreenCover }
private struct CompactAdaptation:Primitive {
  let view:any View
  let adaptation:PresentationAdaptation
  func emit(_ parent:UInt32,_ key:UInt64){view.emit(parent,key)}
}
enum PopoverAttachmentAnchor {
  case point(UnitPoint)
  case rect(AnchorSource<CGRect>)
}
private struct Popover:Primitive {
  let view:any View
  let isPresented:Binding<Bool>
  let attachmentAnchor:PopoverAttachmentAnchor
  let arrowEdge:Edge
  let panel:Group?
  func emit(_ parent:UInt32,_ key:UInt64){
    let name=String(key)
    PocketElement(.dialogAnchor,name,view).emit(parent,key)
    guard visibleBranch,let panel else {return}
    let adaptation=(panel.children.first as? CompactAdaptation)?.adaptation ?? .automatic
    var style="popover "+name+" "+arrowEdge.rawValue
    if case let .point(anchor)=attachmentAnchor{
      style+=" \(anchor.x),\(anchor.y)"
    }
    if environmentValues.horizontalSizeClass == .compact {
      if adaptation == .fullScreenCover {style="full"}
      else if adaptation != .popover && adaptation != .none {style="sheet"}
    }
    Presentation(style:style,content:panel){isPresented.wrappedValue=false}.emit(0,path(key,3))
  }
}
extension View{
  func presentationCompactAdaptation(_ adaptation:PresentationAdaptation)->some View{
    CompactAdaptation(view:self,adaptation:adaptation)
  }
  func popover(isPresented:Binding<Bool>,attachmentAnchor:PopoverAttachmentAnchor = .rect(.bounds),
               arrowEdge:Edge = .top,@ViewBuilder content:()->Group)->some View{
    Popover(view:self,isPresented:isPresented,attachmentAnchor:attachmentAnchor,arrowEdge:arrowEdge,
      panel:isPresented.wrappedValue ? content():nil)
  }
  func popover<Item:Identifiable>(item:Binding<Item?>,attachmentAnchor:PopoverAttachmentAnchor = .rect(.bounds),
              arrowEdge:Edge = .top,@ViewBuilder content:(Item)->Group)->some View{
    let presented=Binding(get:{item.wrappedValue != nil},set:{if !$0 {item.wrappedValue=nil}})
    return Popover(view:self,isPresented:presented,attachmentAnchor:attachmentAnchor,arrowEdge:arrowEdge,
      panel:item.wrappedValue.map(content))
  }
}
