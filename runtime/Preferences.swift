// Preference values flow up the active descendant stack, independently of
// environment overrides. Keys from unrelated subtrees never share a reducer.
protocol PreferenceKey {
  associatedtype Value
  static var defaultValue: Value { get }
  static func reduce(value: inout Value, nextValue: () -> Value)
}
private var preferenceWriters: [ObjectIdentifier: (Any) -> Void] = [:]
private struct WritingPreference<K: PreferenceKey>: Primitive {
  let content: any View
  let make: (UInt64) -> K.Value
  let anchored: Bool
  func emit(_ parent: UInt32, _ key: UInt64) {
    preferenceWriters[ObjectIdentifier(K.self)]?(make(key) as Any)
    if anchored {
      PocketElement(.effect, "anchorBounds \(key)", content).emit(parent, key)
    } else {
      content.emit(parent, key)
    }
  }
}
private final class PreferenceResult<K: PreferenceKey> {
  var value = K.defaultValue
  var received = false
  func append(_ next: K.Value) {
    if received {
      K.reduce(value: &value, nextValue: { next })
    } else {
      value = next
      received = true
    }
  }
}
private struct PreferenceScope<K: PreferenceKey>: Primitive {
  let content: any View
  let result: PreferenceResult<K>
  func emit(_ parent: UInt32, _ key: UInt64) {
    let id = ObjectIdentifier(K.self)
    let previous = preferenceWriters[id]
    preferenceWriters[id] = { raw in
      if let next = raw as? K.Value { result.append(next) }
    }
    content.emit(parent, key)
    preferenceWriters[id] = previous
    if result.received { previous?(result.value as Any) }
  }
}
private final class PriorPreference<V> { var value: V? }
private struct ObservePreference<K: PreferenceKey>: Primitive where K.Value: Equatable {
  let content: any View
  let action: (K.Value) -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let current = PreferenceResult<K>()
    PreferenceScope(content: content, result: current).emit(parent, path(key, 1))
    let prior = retainObject(path(key, 2)) { PriorPreference<K.Value>() }
    guard visibleBranch else { return }
    if current.value != (prior.value ?? K.defaultValue) {
      let value = current.value
      afterRendering(scopedCallback { action(value) })
    }
    prior.value = current.value
  }
}
private struct PreferenceLayer<K: PreferenceKey>: Primitive {
  let content: any View
  let above: Bool
  let builder: (K.Value) -> Group
  private struct Layer: Primitive {
    let result: PreferenceResult<K>
    let builder: (K.Value) -> Group
    func emit(_ parent: UInt32, _ key: UInt64) { builder(result.value).emit(parent, key) }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let result = PreferenceResult<K>()
    let base = PreferenceScope(content: content, result: result)
    let layer = Layer(result: result, builder: builder)
    // Decorations serialize after their source, even for a background.
    let view = above ? base.overlay(layer) : base.background(layer)
    view.emit(parent, key)
  }
}
struct Anchor<Value>: Hashable { fileprivate let id: UInt64 }
struct AnchorSource<Value> {}
extension AnchorSource where Value == CGRect { static var bounds: Self { Self() } }
extension View {
  func preference<K: PreferenceKey>(key: K.Type = K.self, value: K.Value) -> some View {
    WritingPreference<K>(content: self, make: { _ in value }, anchored: false)
  }
  func anchorPreference<K: PreferenceKey, T>(
    key: K.Type = K.self, value: AnchorSource<T>,
    transform: @escaping (Anchor<T>) -> K.Value
  ) -> some View {
    WritingPreference<K>(content: self, make: { transform(Anchor(id: $0)) }, anchored: true)
  }
  func onPreferenceChange<K: PreferenceKey>(
    _ key: K.Type, perform action: @escaping (K.Value) -> Void
  ) -> some View where K.Value: Equatable {
    ObservePreference<K>(content: self, action: action)
  }
  func backgroundPreferenceValue<K: PreferenceKey>(
    _ key: K.Type, @ViewBuilder _ content: @escaping (K.Value) -> Group
  ) -> some View {
    PreferenceLayer<K>(content: self, above: false, builder: content)
  }
  func overlayPreferenceValue<K: PreferenceKey>(
    _ key: K.Type, @ViewBuilder _ content: @escaping (K.Value) -> Group
  ) -> some View {
    PreferenceLayer<K>(content: self, above: true, builder: content)
  }
}

// Only readers using nonlocal coordinates request a browser measurement.
// The host batches origins and sizes with the existing resize messages.
enum CoordinateSpace {
  case local, global
  case named(AnyHashable)
  case scrollView
}
final class GeometryRequests {
  var keys: [String] = []
  private var frames: [String: CGRect] = [:]
  func frame(_ name: String, _ size: CGSize) -> CGRect {
    if !keys.contains(name) { keys.append(name) }
    let previous = frames[name] ?? CGRect(origin: .zero, size: size)
    if name.hasPrefix("anchor:") { return previous }
    return CGRect(origin: previous.origin, size: size)
  }
  func bounds(_ name:String)->CGRect? {
    if !keys.contains(name) { keys.append(name) }
    return frames[name]
  }
  func probes(_ body: Group) -> Group {
    if keys.isEmpty {
      frames.removeAll()
      return body
    }
    frames = frames.filter { keys.contains($0.key) }
    var items: [any View] = [body]
    for name in keys {
      items.append(
        PocketElement(.probe, "origin " + name) { event in
          self.frames[name, default: CGRect(origin: .zero, size: .zero)].origin = CGPoint(
            x: event.x, y: event.y)
        })
      if name.hasPrefix("anchor:") || name.hasPrefix("bounds:") {
        items.append(
          PocketElement(.probe, "size " + name) { event in
            self.frames[name, default: CGRect(origin: .zero, size: .zero)].size = CGSize(
              width: event.x, height: event.y)
          })
      }
    }
    return Group(items)
  }
}
extension GeometryProxy {
  func bounds(of space: CoordinateSpace) -> CGRect? {
    switch space {
    case .local:return CGRect(origin:.zero,size:size)
    case .global:return requests?.bounds("bounds:global")
    case .scrollView:return requests?.bounds("bounds:scroll")
    case .named(let id):return requests?.bounds("bounds:named:\(stableHash(id))")
    }
  }
  func frame(in space: CoordinateSpace) -> CGRect {
    let local = CGRect(origin: .zero, size: size)
    switch space {
    case .local: return local
    case .global: return requests?.frame("global", size) ?? local
    case .scrollView: return requests?.frame("scroll", size) ?? local
    case .named(let id): return requests?.frame("named:\(stableHash(id))", size) ?? local
    }
  }
  subscript(anchor: Anchor<CGRect>) -> CGRect {
    requests?.frame("anchor:\(anchor.id)", size) ?? CGRect(origin: .zero, size: size)
  }
}
extension View {
  func coordinateSpace<T: Hashable>(name: T) -> PocketElement {
    PocketElement(.effect, "coordinateSpace \(stableHash(AnyHashable(name)))", self)
  }
}

var inScrollReader = false
func scrollIndex<ID: Hashable>(_ id: ID) -> UInt64 {
  (id as? Int).map { UInt64(bitPattern: Int64($0)) } ?? stableHash(id)
}
private final class ScrollTarget {
  var sequence: UInt64 = 0
  var command = "0"
}
struct ScrollViewProxy {
  fileprivate let target: ScrollTarget
  func scrollTo<ID: Hashable>(_ id: ID, anchor: UnitPoint? = nil) {
    target.sequence &+= 1
    let alignment = anchor.map { " \($0.x) \($0.y)" } ?? ""
    target.command = "\(target.sequence) \(scrollIndex(id))" + alignment
  }
}
struct ScrollViewReader: Primitive {
  let content: (ScrollViewProxy) -> Group
  init(@ViewBuilder content: @escaping (ScrollViewProxy) -> Group) { self.content = content }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let target = retainObject(path(key, 0xf102)) { ScrollTarget() }
    let was = inScrollReader
    inScrollReader = true
    defer { inScrollReader = was }
    let body = content(ScrollViewProxy(target: target))
    PocketElement(.effect, "scrollReader " + target.command, body).emit(parent, key)
  }
}
