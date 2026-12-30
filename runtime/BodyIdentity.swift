// A value-only parent can construct a reference model in its body and pass it
// to a child. Rebuilding that parent for a change to the child's own @State
// would substitute a new identity (and can restart its request indefinitely).
// Keep the built value, never a rendered subtree. The child still attaches
// state, updates actions and reads the current environment on every pass.
enum PublishedActivity {
  static var created:UInt = 0
  static var reads:UInt = 0
}

final class RetainedBody {
  let content:any View
  let inputs:[AnyHashable]
  private let revision=translationRevision
  private let language=environmentValues.translationScope
  private let scheme=environmentValues.colorScheme
  private let size=environmentValues.dynamicTypeSize
  private let layout=environmentValues.layoutDirection
  private let phase=environmentValues.scenePhase
  private let bounds=viewport
  init?(_ owner:any View,content:any View){
    guard let values=Self.values(owner) else{return nil}
    inputs=values
    self.content=content
  }
  func matches(_ owner:any View)->Bool {
    revision==translationRevision && language==environmentValues.translationScope &&
    scheme==environmentValues.colorScheme && size==environmentValues.dynamicTypeSize &&
    layout==environmentValues.layoutDirection && phase==environmentValues.scenePhase &&
    bounds==viewport && Self.values(owner)==inputs
  }

  // Bounded structural comparison, only for the small parents that create
  // publishers. Never retain closures, bindings, slots, references, large
  // collections or models with unknown equality on this path.
  private static func values(_ owner:any View)->[AnyHashable]? {
    var result:[AnyHashable]=[]
    var remaining=64
    func append(_ value:Any,_ depth:Int)->Bool {
      remaining-=1
      guard depth<7,remaining>=0 else{return false}
      let mirror=Mirror(reflecting:value)
      switch mirror.displayStyle {
      case nil:
        // Swift scalar types (including Bool, Int, Double and String)
        // have no display style. Closures have none either, but do not
        // have a value equality witness.
        guard let scalar=value as? AnyHashable else{return false}
        result.append(scalar)
        return true
      case .optional:
        result.append(!mirror.children.isEmpty)
      case .struct,.tuple,.enum:
        if mirror.children.isEmpty {
          if let scalar=value as? AnyHashable{result.append(scalar);return true}
          return mirror.displayStyle != .enum
        }
        if mirror.displayStyle == .enum{return false}
      default:return false
      }
      for field in mirror.children where !append(field.value,depth+1){return false}
      return true
    }
    return append(owner,0) ? result:nil
  }
}
