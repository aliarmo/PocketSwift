#sourceLocation(file:"PocketSwift+Table.swift",line:1)
@resultBuilder enum TableColumns<Row> {
  static func buildExpression(_ column: TableColumn<Row>) -> [TableColumn<Row>] { [column] }
  static func buildBlock(_ parts: [TableColumn<Row>]...) -> [TableColumn<Row>] { parts.flatMap { $0 } }
  static func buildOptional(_ parts: [TableColumn<Row>]?) -> [TableColumn<Row>] { parts ?? [] }
  static func buildEither(first: [TableColumn<Row>]) -> [TableColumn<Row>] { first }
  static func buildEither(second: [TableColumn<Row>]) -> [TableColumn<Row>] { second }
}
struct TableColumn<Row> {
  let title: String
  let content: (Row) -> Group
  var comparator: KeyPathComparator<Row>?
  var sizing = "minmax(max-content,auto)"
  init(_ title: String, @ViewBuilder content: @escaping (Row) -> Group) {
    self.title=title
    self.content=content
  }
  init<V:Swift.Comparable>(_ title: String, value: KeyPath<Row,V>, @ViewBuilder content: @escaping (Row)->Group) {
    self.init(title,content:content)
    self.comparator=KeyPathComparator(value)
  }
  init<V:Swift.Comparable>(_ title: String,value:KeyPath<Row,V>){
    self.init(title,value:value) { item in Text(verbatim:String(describing:item[keyPath:value])) }
  }
  func width(_ width: CGFloat) -> Self {
    var copy=self
    copy.sizing="\(max(0,width))px"
    return copy
  }
  func width(min:CGFloat=0, ideal:CGFloat?=nil, max:CGFloat = .infinity) -> Self {
    var copy=self
    copy.sizing="minmax(\(min)px,\(max.isFinite ? String(max)+"px":"1fr"))"
    return copy
  }
}

private var tableCells: ((Any)->PocketElement?)?
struct TableRow<Row>: Primitive {
  let row: Row
  init(_ item: Row) {row=item}
  func emit(_ parent: UInt32, _ key: UInt64){
    tableCells?(row)?.emit(parent,key)
  }
}
private struct TableRows<Row:Identifiable>: Primitive {
  let rows: Group
  let columns: [TableColumn<Row>]
  let selection: Binding<Set<Row.ID>>?
  let order: Binding<[KeyPathComparator<Row>]>?
  private func header(_ column:TableColumn<Row>) -> Group {
    guard let order, var descriptor=column.comparator else {return Group([Text(column.title)])}
    let current=order.wrappedValue.first
    let selected=current?.keyPath==descriptor.keyPath
    let reverse=selected && current?.order == .forward
    let button=Button {
      descriptor.order = reverse ? .reverse : .forward
      order.wrappedValue = [descriptor]
    } label: {
      HStack(spacing:4) {
        Text(column.title)
        if selected {Image(systemName:reverse ? "chevron.up":"chevron.down")}
      }
    }
    return Group([button])
  }
  private func line(_ row:Row?) -> PocketElement {
    var cells:[any View]=[]
    var widths:[String]=[]
    var selected=false
    if let selection {
      widths.append("26px")
      if let row {
        selected=selection.wrappedValue.contains(row.id)
        let name=selected ? "checkmark.circle.fill":"circle"
        cells.append(Button {
          var ids=selection.wrappedValue
          if !ids.insert(row.id).inserted { ids.remove(row.id) }
          selection.wrappedValue=ids
        } label:{ Image(systemName:name) }.accessibilityLabel("Select "+String(describing:row.id)))
      }else{
        cells.append(Spacer())
      }
    }
    for column in columns {
      let content=row.map(column.content) ?? header(column)
      cells.append(VStack(alignment:.leading,spacing:0){content})
      widths.append(column.sizing)
    }
    let grid=PocketElement(.grid,"0 8\0"+widths.joined(separator:" ")+"\0center",Group(cells))
    return PocketElement(.effect,row==nil ? "tableHeading" : "tableRow "+(selected ? "selected":"normal"),grid)
  }
  func emit(_ parent: UInt32,_ key:UInt64) {
    let previous=tableCells
    tableCells={ value in (value as? Row).map { self.line($0) } }
    defer {tableCells=previous}
    line(nil).emit(parent,path(key,1))
    rows.emit(parent,path(key,2))
  }
}
func Table<Row:Identifiable>(selection:Binding<Set<Row.ID>>?=nil,sortOrder:Binding<[KeyPathComparator<Row>]>,
  @TableColumns<Row> columns:()->[TableColumn<Row>],@ViewBuilder rows:()->Group) -> PocketElement {
  PocketElement(.list,"table",TableRows(rows:rows(),columns:columns(),selection:selection,order:sortOrder))
}
func Table<R:RandomAccessCollection>(_ data:R,selection:Binding<Set<R.Element.ID>>?=nil,
  sortOrder:Binding<[KeyPathComparator<R.Element>]>?=nil,@TableColumns<R.Element> columns:()->[TableColumn<R.Element>]) -> PocketElement
  where R.Element:Identifiable {
  let views=ForEach(data) { TableRow($0) }
  return PocketElement(.list,"table",TableRows(rows:views,columns:columns(),selection:selection,order:sortOrder))
}
enum TableStyle:String { case automatic, inset, bordered }
extension View {
  func tableStyle(_ style:TableStyle)->PocketElement { PocketElement(.effect,"tableStyle "+style.rawValue,self) }
}
