// Import only Essentials. Loading Foundation here changes overload selection
// in the shared module and links the full ICU tables into every preview.
import struct FoundationEssentials.URL
// The preview hosts one foreground window. Type-check all declared scenes
// but open only the initial WindowGroup, like a compact launch on iPhone.
@resultBuilder enum SceneBuilder {
  static func buildBlock<S:Scene>(_ initial:S)->S {initial}
  static func buildBlock<S:Scene>(_ initial:S,_ next:any Scene,_ rest:any Scene...)->CombinedWindow{
    if let document=initial as? any DocumentSceneHost,
       let launch=([next]+rest).compactMap({$0 as? any DocumentLaunchContent}).first {
      return CombinedWindow(root:document.window(launch:launch))
    }
    return CombinedWindow(root:initial.root)
  }
}
struct CombinedWindow:Scene {let root:any View}
protocol DocumentSceneHost:Scene {
  func window(launch:any DocumentLaunchContent)->any View
}
protocol DocumentLaunchContent:Scene {
  func launchPage(create:@escaping ()->Void)->any View
}
var previewDocumentAction:((URL)throws->Void)?

struct EventModifiers: OptionSet, Hashable {
  let rawValue: Int
  static let command=Self(rawValue:1), shift=Self(rawValue:2)
  static let option=Self(rawValue:4), control=Self(rawValue:8)
  static let capsLock=Self(rawValue:16), numericPad=Self(rawValue:32)
  static let all:Self=[.command,.shift,.option,.control,.capsLock,.numericPad]
}
struct KeyEquivalent: Hashable, ExpressibleByExtendedGraphemeClusterLiteral {
  let character: Character
  init(_ character: Character) { self.character=character }
  init(extendedGraphemeClusterLiteral value: Character) { self.init(value) }
  static let escape=Self("\u{1b}"), `return`=Self("\r"), space=Self(" "), tab=Self("\t")
  static let delete=Self("\u{8}"), deleteForward=Self("\u{7f}")
  static let upArrow=Self("\u{f700}"), downArrow=Self("\u{f701}"), leftArrow=Self("\u{f702}"), rightArrow=Self("\u{f703}")
}
struct KeyboardShortcut: Hashable {
  let key:KeyEquivalent
  let modifiers:EventModifiers
  init(_ key:KeyEquivalent,modifiers:EventModifiers = .command){
    self.key=key; self.modifiers=modifiers
  }
  static let cancelAction=Self(.escape,modifiers:[])
  static let defaultAction=Self(.return,modifiers:[])
}
extension View {
  func keyboardShortcut(_ key:KeyEquivalent,modifiers:EventModifiers = .command)->PocketElement {
    keyboardShortcut(KeyboardShortcut(key,modifiers:modifiers))
  }
  func keyboardShortcut(_ shortcut:KeyboardShortcut?)->PocketElement {
    guard let shortcut else {return PocketElement(.effect,"shortcut",self)}
    return PocketElement(.effect,"shortcut \(shortcut.modifiers.rawValue) \(shortcut.key.character.unicodeScalars.first?.value ?? 0)",self)
  }
}
// Commands use a view tree so the normal slot, environment and accessibility
// machinery applies to menu items, including conditionally disabled buttons.
protocol Commands:View where Body:Commands {}
extension Group:Commands {}
extension Never:Commands {}
typealias CommandsBuilder=ViewBuilder
enum CommandGroupPlacement {
  case appInfo, appSettings, appVisibility, appTermination, systemServices
  case newItem, saveItem, importExport, printItem, undoRedo, pasteboard
  case textEditing, textFormatting, toolbar, sidebar, windowSize
  case windowArrangement, help
}
func CommandGroup(after:CommandGroupPlacement,@ViewBuilder addition:()->Group)->Group{addition()}
func CommandGroup(before:CommandGroupPlacement,@ViewBuilder addition:()->Group)->Group{addition()}
func CommandGroup(replacing:CommandGroupPlacement,@ViewBuilder addition:()->Group)->Group{addition()}
func SidebarCommands() -> Group { Group([]) }
func CommandMenu(_ name:String,@ViewBuilder content:()->Group)->Group { content() }

protocol FocusedValueKey {associatedtype Value}
struct FocusedValues {
  private var values=[ObjectIdentifier:Any]()
  subscript<K:FocusedValueKey>(_ key:K.Type)->K.Value? {
    get {values[ObjectIdentifier(key)] as? K.Value}
    set {values[ObjectIdentifier(key)]=newValue}
  }
}
// Each preview has a single foreground scene. Recollect its publications
// before emitting command bodies so removed views cannot leave stale actions.
var focusedScene=FocusedValues()
@propertyWrapper struct FocusedValue<Value> {
  let keyPath:KeyPath<FocusedValues,Value?>
  init(_ keyPath:KeyPath<FocusedValues,Value?>){self.keyPath=keyPath}
  var wrappedValue:Value?{focusedScene[keyPath:keyPath]}
}
private struct SceneValue<Value>:Primitive {
  let keyPath:WritableKeyPath<FocusedValues,Value?>
  let value:Value?
  let content:any View
  func emit(_ parent:UInt32,_ key:UInt64) {
    focusedScene[keyPath:keyPath]=value
    content.emit(parent,key)
  }
}
struct KeyPress {
  enum Result {case handled, ignored}
}
private typealias KeyAction=()->KeyPress.Result
private var keyActions=[KeyEquivalent:KeyAction]()
private struct KeyReader:Primitive {
  let input:KeyEquivalent
  let action:KeyAction
  let content:any View
  func emit(_ parent:UInt32,_ key:UInt64) {
    let next=keyActions[input]
    let handle:KeyAction={action() == .handled ? .handled : (next?() ?? .ignored)}
    keyActions[input]=handle
    defer{keyActions[input]=next}
    let scalar=input.character.unicodeScalars.first?.value ?? 0
    PocketElement(.effect,"keyPress 0 \(scalar)",content){_ in _=handle()}.emit(parent,key)
  }
}
extension View {
  func focusedSceneValue<T>(_ path:WritableKeyPath<FocusedValues,T?>,_ value:T?)->some View{
    SceneValue(keyPath:path,value:value,content:self)
  }
  func onKeyPress(_ key:KeyEquivalent,action:@escaping ()->KeyPress.Result)->some View{
    KeyReader(input:key,action:action,content:self)
  }
}
private struct CommandItems:Primitive {
  let content:()->Group
  func emit(_ parent:UInt32,_ key:UInt64){content().emit(parent,key)}
}

private struct CommandWindow:Scene {
  let root:any View
}
extension Scene {
  func environment<Model:AnyObject>(_ model:Model)->some Scene{
    CommandWindow(root:Group([root]).environment(model))
  }
  func environmentObject<Model:ObservableObject>(_ model:Model)->some Scene{
    CommandWindow(root:Group([root]).environmentObject(model))
  }
  func environment<T>(_ key:WritableKeyPath<EnvironmentValues,T>,_ value:T)->some Scene{
    CommandWindow(root:Group([root]).environment(key,value))
  }
  func onChange<T:Equatable>(of value:T,initial:Bool=false,_ action:@escaping (T,T)->Void)->some Scene{
    CommandWindow(root:Group([root]).onChange(of:value,initial:initial,action))
  }
  func onChange<T:Equatable>(of value:T,initial:Bool=false,_ action:@escaping ()->Void)->some Scene{
    CommandWindow(root:Group([root]).onChange(of:value,initial:initial,action))
  }
  func onChange<T:Equatable>(of value:T,perform action:@escaping (T)->Void)->some Scene{
    CommandWindow(root:Group([root]).onChange(of:value,perform:action))
  }
  func commands(@CommandsBuilder content:@escaping ()->Group)->some Scene {
    let menu=PocketElement(.effect,"commands",CommandItems(content:content))
    return CommandWindow(root:PocketElement(.z,"center",Group([root,menu])))
  }
}
