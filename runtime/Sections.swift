struct Section: Primitive {
  private let header: (any View)?
  let content: Group
  private let footer: (any View)?
  private var rowBackground: Color?
  private var backgroundView: (any View)?
  private var separators:Edge.Set=[]

  func listSectionSeparator(_ visibility:Visibility,edges:Edge.Set = .vertical)->Self {
    var copy=self
    if visibility == .visible {copy.separators.formUnion(edges)}
    else{copy.separators.subtract(edges)}
    return copy
  }

  func listRowBackground(_ color: Color) -> Self {
    var section = self
    section.rowBackground = color
    section.backgroundView = nil
    return section
  }

  func listRowBackground<Background:View>(_ view:Background) -> Self {
    var section=self
    section.backgroundView = view
    section.rowBackground = .clear
    return section
  }

  init(@ViewBuilder content: () -> Group) {
    self.init(header: nil, footer: nil, content: content)
  }
  init(_ title: String, @ViewBuilder content: () -> Group) {
    self.init(header: Text(title), footer: nil, content: content)
  }
  init(header: (any View)? = nil, footer: (any View)? = nil, @ViewBuilder content: () -> Group) {
    self.header = header
    self.content = content()
    self.footer = footer
  }
  init(@ViewBuilder content: () -> Group, @ViewBuilder header: () -> Group) {
    self.init(header: header(), footer: nil, content: content)
  }
  init(@ViewBuilder content: () -> Group, @ViewBuilder footer: () -> Group) {
    self.init(header: nil, footer: footer(), content: content)
  }
  init(@ViewBuilder content: () -> Group, @ViewBuilder header: () -> Group, @ViewBuilder footer: () -> Group) {
    self.init(header: header(), footer: footer(), content: content)
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let header { PocketElement(.sectionHeader, "", header).emit(parent, path(key, 1)) }
    let lines=separators.isEmpty ? "":" \(separators.rawValue)"
    let rows=PocketElement(.section, (rowBackground?.rawValue ?? "")+lines, content)
    if let backgroundView {
      rows.background(backgroundView).cornerRadius(18).emit(parent,key)
    }else{rows.emit(parent,key)}
    if let footer { PocketElement(.sectionFooter, "", footer).emit(parent, path(key, 2)) }
  }
}
