// Effects are collected while walking the tree, then applied after its state
// slots have been committed. They never mutate the scene being serialized.
private var activeEffects: [UInt64: () -> Void] = [:]
private var nextEffects: [UInt64: () -> Void] = [:]
private var pending: [() -> Void] = []
private var appearances:[()->Void]=[]
var visibleBranch = true

// Keep the first frame for implicit animations. A browser input can arrive
// before the next timer turn, in which case preparation must run first.
func flushAppearances(){
  guard !appearances.isEmpty else{return}
  let batch=appearances
  appearances.removeAll(keepingCapacity:true)
  for action in batch{action()}
}

func afterRendering(_ action: @escaping () -> Void) {
  pending.append(action)
}

func scopedCallback(_ work: @escaping () -> Void) -> () -> Void {
  let dismissal = environmentValues.dismiss
  guard dismissal.action != nil else { return work }
  return { withDismissal(dismissal, work) }
}
func withDismissal(_ action: DismissAction, _ work: () -> Void) {
  let old = environmentValues.dismiss
  environmentValues.dismiss = action
  defer { environmentValues.dismiss = old }
  work()
}
func performEffects() -> Bool {
  if !activeEffects.isEmpty || !nextEffects.isEmpty {
    for (id, disappear) in activeEffects where nextEffects[id] == nil {
      pending.append(disappear)
    }
    swap(&activeEffects, &nextEffects)
    nextEffects.removeAll(keepingCapacity: true)
  }
  if pending.isEmpty { return false }
  let effects = pending
  pending.removeAll(keepingCapacity: true)
  for action in effects { action() }
  return true
}
private struct AppearanceEffect: Primitive {
  let content: any View
  let show: (() -> Void)?
  let hide: (() -> Void)?
  func emit(_ parent: UInt32, _ key: UInt64) {
    if visibleBranch {
      if activeEffects[key] == nil, let show {
        // Commit initial styles before running an onAppear transaction.
        let callback = scopedCallback(show)
        if appearances.isEmpty {DispatchQueue.main.async(execute:flushAppearances)}
        appearances.append { if activeEffects[key] != nil { callback() } }
      }
      nextEffects[key] = hide.map(scopedCallback) ?? {}
    }
    content.emit(parent, path(key, 1))
  }
}
private final class LastValue<T> {
  var value: T
  var ready = false
  init(_ value: T) { self.value = value }
}
private struct Change<T: Equatable>: Primitive {
  let content: any View
  let value: T
  let initial: Bool
  let action: (T, T) -> Void
  func emit(_ parent: UInt32, _ key: UInt64) {
    let state = retainObject(key) { LastValue(value) }
    let old = state.value
    if (state.ready && old != value) || (!state.ready && initial) {
      pending.append(scopedCallback { action(old, value) })
    }
    state.value = value
    state.ready = true
    content.emit(parent, path(key, 2))
  }
}
extension View {
  func onAppear(perform action: @escaping () -> Void = {}) -> some View {
    AppearanceEffect(content: self, show: action, hide: nil)
  }
  func onDisappear(perform action: @escaping () -> Void) -> some View {
    AppearanceEffect(content: self, show: nil, hide: action)
  }
  func onChange<T: Equatable>(
    of value: T, initial: Bool = false, _ action: @escaping (T, T) -> Void
  ) -> some View {
    Change(content: self, value: value, initial: initial, action: action)
  }
  func onChange<T: Equatable>(of value: T, initial: Bool = false, _ action: @escaping () -> Void)
    -> some View
  {
    Change(content: self, value: value, initial: initial) { _, _ in action() }
  }
  func onChange<T: Equatable>(of value: T, perform action: @escaping (T) -> Void) -> some View {
    Change(content: self, value: value, initial: false) { _, new in action(new) }
  }
  func onSubmit(_ action: @escaping () -> Void) -> PocketElement {
    onSubmit(of:.text,action)
  }
  func onSubmit(of triggers:SubmitTriggers,_ action:@escaping ()->Void)->PocketElement {
    PocketElement(.submit, String(triggers.rawValue), self) { _ in action() }
  }
  func submitScope(_ isBlocking:Bool = true)->PocketElement{
    PocketElement(.submit, isBlocking ? "scope" : "0", self)
  }
}
