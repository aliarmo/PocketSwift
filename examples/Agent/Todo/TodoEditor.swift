import SwiftUI

struct TodoEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State private var item: TodoItem
    @State private var hasDueDate: Bool
    @State private var dueDate: Date
    private let onSave: (TodoItem) -> Void

    init(item: TodoItem, onSave: @escaping (TodoItem) -> Void) {
        _item = State(initialValue: item)
        _hasDueDate = State(initialValue: item.dueDate != nil)
        _dueDate = State(initialValue: item.dueDate ?? DueDate.daysFromToday(0))
        self.onSave = onSave
    }

    private var trimmedTitle: String {
        item.title.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("内容") {
                    TextField("要做什么？", text: $item.title)
                }
                Section("优先级") {
                    Picker("优先级", selection: $item.priority) {
                        ForEach(TodoPriority.allCases) { option in
                            Text(option.title).tag(option)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                }
                Section("截止日期") {
                    Toggle("设置截止日期", isOn: $hasDueDate)
                    if hasDueDate {
                        DatePicker("日期", selection: $dueDate, displayedComponents: .date)
                            .environment(\.locale, Locale(identifier: "zh_CN"))
                    }
                }
            }
            .navigationTitle("待办详情")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存", action: save)
                        .disabled(trimmedTitle.isEmpty)
                }
            }
        }
        .tint(Theme.accent)
    }

    private func save() {
        var result = item
        result.title = trimmedTitle
        result.dueDate = hasDueDate ? Calendar.current.startOfDay(for: dueDate) : nil
        onSave(result)
        dismiss()
    }
}
