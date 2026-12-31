import SwiftUI
import SwiftData

struct DayGroup: Identifiable {
    let day: Date
    let entries: [Entry]
    var id: Date { day }

    static func make(from entries: [Entry]) -> [DayGroup] {
        let groups = Dictionary(grouping: entries) { Calendar.current.startOfDay(for: $0.date) }
        return groups.keys.sorted(by: >).map { day in
            DayGroup(day: day, entries: (groups[day] ?? []).sorted { $0.date > $1.date })
        }
    }
}

struct EntriesView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Entry.date, order: .reverse) private var allEntries: [Entry]
    @Binding var month: Date
    @State private var isAdding = false
    @State private var editing: Entry?

    private var entries: [Entry] {
        allEntries.filter { Month.contains($0.date, month: month) }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    BalanceCard(month: $month, income: entries.total(.income), expense: entries.total(.expense))
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }

                if entries.isEmpty {
                    Section {
                        VStack(spacing: 12) {
                            Image(systemName: "note.text")
                                .font(.system(size: 34))
                                .foregroundStyle(Theme.accent)
                            Text("这个月还没有记录")
                                .font(.headline)
                            Button("记一笔") { isAdding = true }
                                .buttonStyle(.borderedProminent)
                                .controlSize(.large)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 28)
                    }
                }

                ForEach(DayGroup.make(from: entries)) { group in
                    Section {
                        ForEach(group.entries) { entry in
                            Button {
                                editing = entry
                            } label: {
                                EntryRow(entry: entry)
                            }
                            .buttonStyle(.plain)
                            .swipeActions(edge: .trailing) {
                                Button(role: .destructive) {
                                    context.delete(entry)
                                    try? context.save()
                                } label: {
                                    Label("删除", systemImage: "trash")
                                }
                            }
                        }
                    } header: {
                        Text(Month.dayTitle(group.day))
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("记账")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isAdding = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("记一笔")
                }
            }
            .sheet(isPresented: $isAdding) {
                EntryEditor(entry: nil, month: month) { month = Month.start(of: $0) }
            }
            .sheet(item: $editing) { entry in
                EntryEditor(entry: entry, month: month) { month = Month.start(of: $0) }
            }
        }
    }
}
