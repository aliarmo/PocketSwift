import SwiftUI
import SwiftData
import Charts

struct CategoryTotal: Identifiable {
    let category: EntryCategory
    let cents: Int64
    let count: Int
    let share: Double
    var id: String { category.rawValue }

    var percentText: String {
        let percent = share * 100
        return percent < 1 ? "<1%" : "\(Int(percent.rounded()))%"
    }

    static func make(from entries: [Entry], kind: EntryKind) -> [CategoryTotal] {
        let sum = entries.total(kind)
        guard sum > 0 else { return [] }
        return kind.categories.compactMap { category -> CategoryTotal? in
            let matching = entries.filter { $0.category == category }
            guard !matching.isEmpty else { return nil }
            let cents = matching.total(kind)
            return CategoryTotal(category: category, cents: cents, count: matching.count, share: Double(cents) / Double(sum))
        }
        .sorted { $0.cents > $1.cents }
    }
}

struct SummaryView: View {
    @Query(sort: \Entry.date, order: .reverse) private var allEntries: [Entry]
    @Binding var month: Date
    @State private var kind: EntryKind = .expense

    private var entries: [Entry] {
        allEntries.filter { $0.kind == kind && Month.contains($0.date, month: month) }
    }

    private var totals: [CategoryTotal] {
        CategoryTotal.make(from: entries, kind: kind)
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    MonthPicker(month: $month)
                    Picker("类型", selection: $kind) {
                        ForEach(EntryKind.allCases) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()

                    if totals.isEmpty {
                        VStack(spacing: 10) {
                            Image(systemName: "chart.pie")
                                .font(.system(size: 34))
                                .foregroundStyle(Theme.accent)
                            Text("这个月还没有\(kind.title)")
                                .font(.headline)
                            Text("记一笔后，这里会按分类汇总。")
                                .font(.subheadline)
                                .foregroundStyle(Color.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 36)
                    } else {
                        donut
                    }
                }

                if !totals.isEmpty {
                    Section("分类汇总") {
                        ForEach(totals) { item in
                            NavigationLink(value: item.category) {
                                row(item)
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("月度汇总")
            .navigationDestination(for: EntryCategory.self) { category in
                CategoryDetailView(category: category, month: month)
            }
        }
    }

    private var donut: some View {
        ZStack {
            Chart(totals) { item in
                SectorMark(
                    angle: .value("金额", Double(item.cents) / 100),
                    innerRadius: .ratio(0.68),
                    angularInset: 1.5
                )
                .foregroundStyle(item.category.color)
            }
            .chartLegend(.hidden)
            .accessibilityHidden(true)

            VStack(spacing: 2) {
                Text("总\(kind.title)")
                    .font(.caption)
                    .foregroundStyle(Color.secondary)
                Text(Money.text(entries.total(kind)))
                    .font(.system(size: 22, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .frame(width: 130)
        }
        .frame(height: 220)
        .padding(.vertical, 12)
    }

    private func row(_ item: CategoryTotal) -> some View {
        HStack(spacing: 12) {
            CategoryIcon(category: item.category)
            VStack(spacing: 6) {
                HStack {
                    Text(item.category.title)
                    Text(item.percentText)
                        .font(.caption)
                        .foregroundStyle(Color.secondary)
                    Spacer(minLength: 8)
                    Text(Money.text(item.cents))
                        .fontWeight(.semibold)
                        .monospacedDigit()
                        .lineLimit(1)
                }
                ProgressView(value: item.share)
                    .tint(item.category.color)
                    .accessibilityHidden(true)
                Text("\(item.count) 笔")
                    .font(.caption)
                    .foregroundStyle(Color.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.vertical, 4)
    }
}

struct CategoryDetailView: View {
    @Query(sort: \Entry.date, order: .reverse) private var allEntries: [Entry]
    let category: EntryCategory
    let month: Date

    private var entries: [Entry] {
        allEntries.filter { $0.category == category && Month.contains($0.date, month: month) }
    }

    var body: some View {
        List {
            Section {
                LabeledContent(Month.title(month) + "合计", value: Money.text(entries.total(category.kind)))
                    .font(.headline)
            }
            ForEach(DayGroup.make(from: entries)) { group in
                Section {
                    ForEach(group.entries) { entry in
                        EntryRow(entry: entry)
                    }
                } header: {
                    Text(Month.dayTitle(group.day))
                }
            }
        }
        .listStyle(.insetGrouped)
        .navigationTitle(category.title)
        .navigationBarTitleDisplayMode(.inline)
    }
}
