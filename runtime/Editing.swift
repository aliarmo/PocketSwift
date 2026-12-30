private final class Editing {
  var value = EditMode.inactive
  var binding: Binding<EditMode> { Binding(get:{self.value},set:{self.value=$0}) }
}
func newEditMode() -> Binding<EditMode> { Editing().binding }

func withEditScope(_ key: UInt64, _ body: () -> Void) {
  let saved = environmentValues.editMode
  environmentValues.editMode = retainObject(key) { Editing() }.binding
  defer { environmentValues.editMode = saved }
  body()
}
struct EditButton: Primitive {
  func emit(_ parent: UInt32, _ key: UInt64) {
    let mode = environmentValues.editMode
    let editing = mode?.wrappedValue.isEditing ?? false
    Button(editing ? "Done" : "Edit") {
      mode?.animation().wrappedValue = editing ? .inactive : .active
    }.emit(parent, key)
  }
}

// Capture the collection index, not its identity. The keyed row keeps the same
// control while its action slot is refreshed after an insertion or deletion.
struct EditableRows: Primitive {
  let rows: Group
  let remove: ((Int) -> Void)?
  var move: ((Int, Int) -> Void)?
  var alwaysEditing=false
  func emit(_ parent: UInt32, _ key: UInt64) {
    let editing = alwaysEditing || environmentValues.editMode?.wrappedValue.isEditing == true
    let count = rows.children.count
    for i in rows.children.indices {
      let rowKey = path(key, rows.keys?[i] ?? UInt64(i))
      let row = rows.children[i]
      if !editing {
        if let remove {
          PocketElement(.swipeRow,localizedTitle("Delete"),row){ _ in remove(i) }.emit(parent,rowKey)
        } else {
          row.emit(parent, rowKey)
        }
        continue
      }
      PocketElement(.h, "12 center", Group {
        if let remove {
          Button(role: .destructive, action: { remove(i) }) {
            Image(systemName: "minus.circle.fill").font(.title2)
          }.accessibilityLabel("Delete")
        }
        Group([row]).frame(maxWidth: .infinity, alignment: .leading)
        if let move, count > 1 {
          PocketElement(.effect, "moveHandle \(key) \(i) \(count)") { event in
            guard event.phase == 0, let target = Int(exactly: event.x),
              (0...count).contains(target), target != i, target != i + 1
            else { return }
            move(i, target)
          }
        }
      }).emit(parent, rowKey)
    }
  }
}

enum HorizontalEdge: String { case leading, trailing }

// Store both edges in the same row, even when swipeActions is chained.
// The action views keep their usual IDs, tints and Swift callbacks.
struct SwipeActions: Primitive {
  let content: any View
  private var leading: Group?
  private var trailing: Group?
  private var full: Int = 0
  private var presentation:((Bool)->Void)?
  init(_ content: any View) { self.content = content }
  func swipeActions(edge: HorizontalEdge = .trailing, allowsFullSwipe: Bool = true,
                    @ViewBuilder content: () -> Group) -> Self {
    var copy = self
    let bit = edge == .leading ? 1 : 2
    if allowsFullSwipe { copy.full |= bit } else { copy.full &= ~bit }
    let choices=content()
    if edge == .leading {copy.leading=Group([copy.leading ?? Group([]),choices])}
    else {copy.trailing=Group([copy.trailing ?? Group([]),choices])}
    return copy
  }
  func swipeActions(edge:HorizontalEdge = .trailing,allowsFullSwipe:Bool=true,
      @ViewBuilder content:()->Group,onPresentationChanged:@escaping(Bool)->Void)->Self{
    var copy=swipeActions(edge:edge,allowsFullSwipe:allowsFullSwipe,content:content)
    copy.presentation=onPresentationChanged
    return copy
  }
  func emit(_ parent: UInt32, _ key: UInt64) {
    var children = [content]
    if let leading { children.append(PocketElement(.effect, "rowActions leading", leading)) }
    if let trailing { children.append(PocketElement(.effect, "rowActions trailing", trailing)) }
    let event:((Event)->Void)?=presentation.map{callback in {callback($0.x != 0)}}
    PocketElement(.swipeRow, "\0\(full | (event==nil ? 0:4))", Group(children),event).emit(parent, key)
  }
}
extension View {
  func swipeActionsContainer()->PocketElement{PocketElement(.effect,"swipeContainer",self)}
  func swipeActions(edge:HorizontalEdge = .trailing,allowsFullSwipe:Bool=true,
                    @ViewBuilder content:()->Group,onPresentationChanged:@escaping(Bool)->Void)->SwipeActions{
    SwipeActions(self).swipeActions(edge:edge,allowsFullSwipe:allowsFullSwipe,
      content:content,onPresentationChanged:onPresentationChanged)
  }
  @_disfavoredOverload
  func swipeActions<Actions:View>(edge:HorizontalEdge = .trailing,allowsFullSwipe:Bool=true,
                                  content:()->Actions)->SwipeActions{
    SwipeActions(self).swipeActions(edge:edge,allowsFullSwipe:allowsFullSwipe){content()}
  }
  func swipeActions(edge: HorizontalEdge = .trailing, allowsFullSwipe: Bool = true,
                    @ViewBuilder content: () -> Group) -> SwipeActions {
    SwipeActions(self).swipeActions(edge: edge, allowsFullSwipe: allowsFullSwipe, content: content)
  }
}
