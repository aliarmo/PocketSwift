import SwiftUI

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct ContentView: View {
    @AppStorage("todos") private var storedTodos = "[]"
    @State private var draft = ""
    @State private var draftPriority: TodoPriority = .medium
    @State private var draftDueDate: Date? = nil
    @State private var editingItem: TodoItem? = nil
    @State private var filter: TodoFilter = .all
    @State private var searchText = ""

    private var items: [TodoItem] {
        TodoCoder.decode(storedTodos)
    }

    var body: some View {
        let allItems = items
        let visible = filtered(allItems)

        NavigationStack {
            List {
                Section {
                    ProgressCard(done: allItems.filter { $0.isDone }.count, total: allItems.count)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }

                Section {
                    Picker("筛选", selection: $filter) {
                        ForEach(TodoFilter.allCases) { option in
                            Text(option.rawValue).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }

                Section {
                    if visible.isEmpty {
                        emptyState
                            .listRowBackground(Color.clear)
                    } else {
                        ForEach(visible) { item in
                            TodoRow(item: item, onToggle: { toggle(item) }, onEdit: { editingItem = item })
                                .swipeActions(edge: .trailing) {
                                    Button(role: .destructive) {
                                        delete(item)
                                    } label: {
                                        Label("删除", systemImage: "trash")
                                    }
                                }
                                .contextMenu {
                                    Button(role: .destructive) {
                                        delete(item)
                                    } label: {
                                        Label("删除", systemImage: "trash")
                                    }
                                }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("待办")
            .searchable(
                text: $searchText,
                placement: .navigationBarDrawer(displayMode: .always),
                prompt: "搜索待办"
            )
            .safeAreaInset(edge: .bottom) {
                AddBar(
                    text: $draft,
                    priority: $draftPriority,
                    dueDate: $draftDueDate,
                    onAdd: add,
                    onPickDate: openDraftEditor
                )
            }
            .sheet(item: $editingItem) { item in
                TodoEditor(item: item, onSave: upsert)
            }
        }
        .tint(Theme.accent)
    }

    private var emptyState: some View {
        if !searchQuery.isEmpty {
            return EmptyStateView(
                icon: "magnifyingglass",
                title: "没有找到“\(searchQuery)”",
                message: filter == .all ? "换个关键词试试" : "换个关键词，或切换到“全部”再试"
            )
        }
        if filter == .done {
            return EmptyStateView(icon: "checkmark.seal", title: "还没有已完成的待办", message: "完成一件，它就会出现在这里")
        }
        return EmptyStateView(icon: "checklist", title: "没有待办事项", message: "在下方输入，添加一件要做的事")
    }

    private var searchQuery: String {
        searchText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func filtered(_ list: [TodoItem]) -> [TodoItem] {
        let query = searchQuery
        let matches = query.isEmpty ? list : list.filter {
            $0.title.range(of: query, options: .caseInsensitive) != nil
        }
        let sorted = matches.sorted(by: TodoItem.comesBefore)
        switch filter {
        case .all: return sorted
        case .active: return sorted.filter { !$0.isDone }
        case .done: return sorted.filter { $0.isDone }
        }
    }

    private func save(_ list: [TodoItem]) {
        guard let json = TodoCoder.encode(list) else { return }
        withAnimation {
            storedTodos = json
        }
    }

    private func add() {
        let title = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty else { return }
        upsert(TodoItem(title: title, priority: draftPriority, dueDate: draftDueDate))
    }

    private func openDraftEditor() {
        editingItem = TodoItem(
            title: draft,
            priority: draftPriority,
            dueDate: draftDueDate ?? DueDate.daysFromToday(0)
        )
    }

    private func upsert(_ item: TodoItem) {
        var list = items
        if let index = list.firstIndex(where: { $0.id == item.id }) {
            list[index] = item
            save(list)
        } else {
            list.insert(item, at: 0)
            save(list)
            draft = ""
            draftPriority = .medium
            draftDueDate = nil
            searchText = ""
            if filter == .done { filter = .all }
        }
    }

    private func toggle(_ item: TodoItem) {
        var list = items
        guard let index = list.firstIndex(where: { $0.id == item.id }) else { return }
        list[index].isDone.toggle()
        save(list)
    }

    private func delete(_ item: TodoItem) {
        save(items.filter { $0.id != item.id })
    }
}

#Preview {
    ContentView()
}
