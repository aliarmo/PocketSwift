import FoundationEssentials

enum PickerStyle { case automatic, menu, segmented, inline, navigationLink, wheel, tabs, palette }
func SegmentedPickerStyle() -> PickerStyle { .segmented }
func MenuPickerStyle() -> PickerStyle { .menu }
func InlinePickerStyle() -> PickerStyle { .inline }
func WheelPickerStyle() -> PickerStyle { .wheel }

// Keep the original ForEach identity only while evaluating a picker. Ordinary
// lists can continue to stream rows and store only their 64-bit structural keys.
private(set) var collectingOptions = false
struct PickerTag: Primitive {
  let content: any View
  let value: Any
  func emit(_ parent: UInt32, _ key: UInt64) {
    if let capture=symbolCapture{capture.label(self,key)}
    else if insideList,let tag=value as? AnyHashable,let row=selectedListLink(tag,Group([content])){
      row.emit(parent,key)
    }
    else{content.emit(parent,key)}
  }
}
extension View {
  func tag<T: Hashable>(_ value: T) -> PickerTag { PickerTag(content: self, value: value) }
  func pickerStyle(_ style:PickerStyle) -> some View {
    environment(\.pickerStyle,style)
  }
}
struct Picker<Selection: Hashable>: Primitive {
  private let title: String
  private var customLabel:Group?
  private let selection: Binding<Selection>
  private var values: [Selection] = []
  private var labels: [String] = []
  private var style = PickerStyle.automatic

  init(_ title: String, selection: Binding<Selection>, @ViewBuilder content: () -> Group) {
    self.title = title
    self.selection = selection
    let original = collectingOptions
    collectingOptions = true
    defer { collectingOptions = original }
    collect(content(), tag: nil)
  }
  init<Label:View>(selection:Binding<Selection>,label:Label,@ViewBuilder content:()->Group){
    self.init(controlTitle(label),selection:selection,content:content)
    customLabel=Group([label])
  }
  init(selection:Binding<Selection>,@ViewBuilder content:()->Group,@ViewBuilder label:()->Group){
    self.init(selection:selection,label:label(),content:content)
  }
  private mutating func collect(_ view: any View, tag: Any?) {
    if let item = view as? PickerTag {
      // An explicit .tag overrides the enclosing ForEach identity.
      collect(item.content, tag: item.value)
    } else if let section = view as? Section {
      collect(section.content, tag: tag)
    } else if let group = view as? Group {
      for child in group.children { collect(child, tag: tag) }
    } else if let rows = view as? RangeRows {
      // A constant range with no id uses zero-based positions. An explicit
      // id: \.self uses actual range values, even for a non-zero lower bound.
      for (offset, i) in rows.data.enumerated() {
        collect(rows.content(i), tag: rows.positional ? offset : i[keyPath: rows.id])
      }
    } else if let image=view as? Image, !image.systemName.isEmpty,let choice=tag as? Selection {
      labels.append("\u{1}"+image.systemName)
      values.append(choice)
    } else if let element = view as? PocketElement {
      if element.kind == .text, let choice = tag as? Selection {
        labels.append(element.value)
        values.append(choice)
      } else if (element.kind == .h || element.kind == .v || element.kind == .z),
        let choice=tag as? Selection,!controlTitle(element).isEmpty{
        // A tagged Label or HStack is a single option. Its icon is not a
        // second choice with the same ID. Keep image-only tags below.
        labels.append(controlTitle(element))
        values.append(choice)
      } else if let children = element.children {
        collect(children, tag: tag)
      }
    }
  }
  func pickerStyle(_ style: PickerStyle) -> Self {
    var copy = self
    copy.style = style
    return copy
  }
  private func control(_ kind: Kind, index: Int, close: Bool = false) -> PocketElement {
    let names=kind == .segments || kind == .inlinePicker ? labels : labels.map{$0.hasPrefix("\u{1}") ? String($0.dropFirst()):$0}
    return PocketElement(kind, ([String(index), title] + names).joined(separator: "\0")) { event in
      let i = Int(event.x)
      guard values.indices.contains(i) else { return }
      selection.wrappedValue = values[i]
      if close { environmentValues.dismiss() }
    }
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let index = values.firstIndex(of: selection.wrappedValue) ?? -1
    switch style == .automatic ? environmentValues.pickerStyle : style {
    case .navigationLink:
      NavigationLink {
        List { control(.inlinePicker, index: index, close: true) }
          .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
      } label: {
        HStack {
          if let customLabel {customLabel}else{Text(title).foregroundStyle(.primary)}
          Spacer()
          if labels.indices.contains(index) { Text(labels[index]).foregroundStyle(.secondary) }
          Image(systemName: "chevron.right").foregroundStyle(.secondary)
        }
      }.emit(parent, key)
    case .inline: control(.inlinePicker, index: index).emit(parent, key)
    case .wheel: control(.wheel,index:index).emit(parent,key)
    case .segmented,.tabs,.palette: control(.segments, index: index).emit(parent, key)
    default:
      if dismissChoice != nil{
        control(.inlinePicker,index:index).emit(parent,key)
      }else if let customLabel{
        HStack {customLabel;control(.picker,index:index)}.emit(parent,key)
      }else if environmentValues.insideForm && !title.isEmpty {
        let row=HStack {Text(title);Spacer();control(.picker,index:index)}
        PocketElement(.effect,"formPicker",row).emit(parent,key)
      }else{control(.picker, index: index).emit(parent, key)}
    }
  }
}

struct DatePickerComponents: OptionSet {
  let rawValue: Int
  static let date = Self(rawValue: 1)
  static let hourAndMinute = Self(rawValue: 2)
}
enum DatePickerStyle:String { case automatic,compact,wheel,graphical }
func WheelDatePickerStyle()->DatePickerStyle{.wheel}
func GraphicalDatePickerStyle()->DatePickerStyle{.graphical}
func CompactDatePickerStyle()->DatePickerStyle{.compact}
struct DatePicker: Primitive {
  @_disfavoredOverload
  init(_ title:LocalizedStringKey,selection:Binding<Date>,displayedComponents:DatePickerComponents = [.date,.hourAndMinute]){
    self.init(title.resolved,selection:selection,displayedComponents:displayedComponents)
  }
  @_disfavoredOverload
  init<R:RangeExpression>(_ title:LocalizedStringKey,selection:Binding<Date>,in range:R,displayedComponents:DatePickerComponents = [.date,.hourAndMinute]) where R.Bound==Date{
    self.init(title.resolved,selection:selection,displayedComponents:displayedComponents)
    if let range=range as? ClosedRange<Date>{lower=range.lowerBound;upper=range.upperBound}
    if let range=range as? PartialRangeFrom<Date>{lower=range.lowerBound}
    if let range=range as? PartialRangeThrough<Date>{upper=range.upperBound}
  }
  let title: String
  let selection: Binding<Date>
  let components: DatePickerComponents
  var lower: Date?
  var upper: Date?
  var style=DatePickerStyle.automatic
  private var hideTitle=false
  func labelsHidden()->Self {
    var copy=self
    copy.hideTitle=true
    return copy
  }
  func datePickerStyle(_ style:DatePickerStyle)->Self{
    var copy=self
    copy.style=style
    return copy
  }

  init(
    _ title: String, selection: Binding<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute]
  ) {
    self.title = title
    self.selection = selection
    self.components = displayedComponents
  }
  init(
    _ title: String, selection: Binding<Date>, in range: ClosedRange<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute]
  ) {
    self.init(title, selection: selection, displayedComponents: displayedComponents)
    lower = range.lowerBound
    upper = range.upperBound
  }
  init(
    _ title: String, selection: Binding<Date>, in range: PartialRangeFrom<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute]
  ) {
    self.init(title, selection: selection, displayedComponents: displayedComponents)
    lower = range.lowerBound
  }
  init(
    _ title: String, selection: Binding<Date>, in range: PartialRangeThrough<Date>,
    displayedComponents: DatePickerComponents = [.date, .hourAndMinute]
  ) {
    self.init(title, selection: selection, displayedComponents: displayedComponents)
    upper = range.upperBound
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    let mode =
      components == .date ? "date" : components == .hourAndMinute ? "time" : "datetime-local"
    let current = selection.wrappedValue.timeIntervalSince1970
    let min = lower.map { String($0.timeIntervalSince1970) } ?? "-"
    let max = upper.map { String($0.timeIntervalSince1970) } ?? "-"
    let field=PocketElement(.dateField, "\(mode) \(current) \(min) \(max) \(style.rawValue)\0" + title) { event in
        var date = Date(timeIntervalSince1970: event.x)
        if let lower, date < lower { date = lower }
        if let upper, date > upper { date = upper }
        selection.wrappedValue = date
    }
    if style == .wheel {
      VStack(alignment:.leading,spacing:4){
        if !title.isEmpty && !hideTitle {Text(title)}
        field.frame(maxWidth:.infinity)
      }.emit(parent,key)
    }else{
      HStack {
        if !title.isEmpty && !hideTitle {
          Text(title)
          Spacer()
        }
        field
      }.emit(parent, key)
    }
  }
}

func ProgressView() -> PocketElement { PocketElement(.spinner) }
func ProgressView(_ title: String) -> PocketElement {
  VStack {
    ProgressView()
    Text(title).font(.caption).foregroundStyle(.secondary)
  }
}
