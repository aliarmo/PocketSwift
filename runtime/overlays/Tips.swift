#sourceLocation(file:"PocketSwift+Tips.swift",line:1)
// Tip eligibility and dismissals are scoped to the live preview. No iCloud
// store, system configuration or notification registration is involved.
enum Tips {
  enum InvalidationReason { case actionPerformed, tipClosed }
  fileprivate static var configured = false
  fileprivate static var dismissed = Set<String>()
  static func configure() throws { configured = true }
  static func resetDatastore() throws { dismissed.removeAll() }
}
protocol Tip {
  var title: Text { get }
  var message: Text? { get }
  var image: Image? { get }
}
extension Tip {
  var message: Text? { nil }
  var image: Image? { nil }
  var shouldDisplay: Bool {
    Tips.configured && !Tips.dismissed.contains(String(reflecting: Self.self))
  }
  func invalidate(reason: Tips.InvalidationReason) {
    Tips.dismissed.insert(String(reflecting: Self.self))
  }
}
struct TipView<T: Tip>: View {
  private let tip: T
  init(_ tip: T, arrowEdge: Edge? = nil) { self.tip = tip }
  var body: some View {
    if tip.shouldDisplay {
      HStack(alignment: .top, spacing: 10) {
        if let image = tip.image { image.foregroundStyle(.tint) }
        VStack(alignment: .leading, spacing: 5) {
          tip.title.font(.headline)
          if let message = tip.message { message.font(.subheadline).foregroundStyle(.secondary) }
        }
        Button { tip.invalidate(reason: .tipClosed) } label: {
          Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
        }.accessibilityLabel("Dismiss tip")
      }
      .padding(12)
      .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16))
    }
  }
}
extension View {
  func popoverTip<T: Tip>(_ tip: T?, arrowEdge: Edge? = nil) -> some View {
    let visible = Binding(get: { tip?.shouldDisplay == true }, set: { value in
      if !value { tip?.invalidate(reason: .tipClosed) }
    })
    return popover(isPresented: visible) {
      if let tip {
        TipView(tip, arrowEdge: arrowEdge).presentationCompactAdaptation(.popover)
      }
    }
  }
}
