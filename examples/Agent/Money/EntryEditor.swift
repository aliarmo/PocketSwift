import SwiftUI
import SwiftData

struct EntryEditor: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss

    let entry: Entry?
    let onSave: (Date) -> Void

    @State private var kind: EntryKind
    @State private var category: EntryCategory
    @State private var amount: String
    @State private var date: Date
    @State private var note: String
    @State private var confirmsDelete = false
    @FocusState private var amountFocused: Bool

    init(entry: Entry?, month: Date, onSave: @escaping (Date) -> Void) {
        self.entry = entry
        self.onSave = onSave
        let now = Date()
        let defaultDate = Month.contains(now, month: month) ? now : Month.start(of: month)
        _kind = State(initialValue: entry?.kind ?? .expense)
        _category = State(initialValue: entry?.category ?? .food)
        _amount = State(initialValue: entry.map { Money.plain($0.cents) } ?? "")
        _date = State(initialValue: entry?.date ?? defaultDate)
        _note = State(initialValue: entry?.note ?? "")
    }

    private var cents: Int64 { Money.cents(from: amount) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("类型", selection: $kind) {
                        ForEach(EntryKind.allCases) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()

                    HStack(spacing: 6) {
                        Text("¥")
                            .font(.system(size: 30, weight: .semibold, design: .rounded))
                            .foregroundStyle(Color.secondary)
                        TextField("0.00", text: $amount)
                            .font(.system(size: 40, weight: .bold, design: .rounded))
                            .keyboardType(.decimalPad)
                            .focused($amountFocused)
                            .accessibilityLabel("金额")
                    }
                    .frame(minHeight: 60)
                }

                Section("分类") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 5), spacing: 10) {
                        ForEach(kind.categories) { item in
                            categoryButton(item)
                        }
                    }
                    .padding(.vertical, 6)
                }

                Section("备注") {
                    TextField("写点什么，比如和谁吃饭（可选）", text: $note, axis: .vertical)
                        .lineLimit(1...4)
                        .frame(minHeight: 44)
                        .accessibilityLabel("备注")
                }

                Section {
                    DatePicker("日期", selection: $date, in: ...Date(), displayedComponents: .date)
                }

                if entry != nil {
                    Section {
                        Button("删除这笔记录", role: .destructive) { confirmsDelete = true }
                            .frame(maxWidth: .infinity)
                    }
                }
            }
            .navigationTitle(entry == nil ? "记一笔" : "编辑记录")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存") { save() }
                        .disabled(cents <= 0)
                }
            }
            .onChange(of: kind) { _, newKind in
                if category.kind != newKind {
                    category = newKind.categories[0]
                }
            }
            .onChange(of: amount) { _, newValue in
                let clean = Money.sanitize(newValue)
                if clean != newValue { amount = clean }
            }
            .onAppear {
                if entry == nil { amountFocused = true }
            }
            .alert("删除这笔记录？", isPresented: $confirmsDelete) {
                Button("删除", role: .destructive) { deleteEntry() }
                Button("取消", role: .cancel) {}
            } message: {
                Text("删除后无法恢复。")
            }
        }
        .tint(Theme.accent)
    }

    private func categoryButton(_ item: EntryCategory) -> some View {
        let selected = item == category
        return Button {
            category = item
        } label: {
            VStack(spacing: 5) {
                CategoryIcon(category: item, size: 42)
                    .padding(3)
                    .overlay(
                        Circle().stroke(selected ? item.color : Color.clear, lineWidth: 2.5)
                    )
                Text(item.title)
                    .font(.caption)
                    .fontWeight(selected ? .bold : .regular)
                    .foregroundStyle(selected ? Color.primary : Color.secondary)
            }
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func save() {
        guard cents > 0 else { return }
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if let entry {
            entry.cents = cents
            entry.categoryRaw = category.rawValue
            entry.date = date
            entry.note = trimmed
        } else {
            context.insert(Entry(cents: cents, category: category, date: date, note: trimmed))
        }
        try? context.save()
        onSave(date)
        dismiss()
    }

    private func deleteEntry() {
        if let entry {
            context.delete(entry)
            try? context.save()
        }
        dismiss()
    }
}
