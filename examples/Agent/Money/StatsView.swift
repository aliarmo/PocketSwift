import SwiftUI
import SwiftData
import Charts

enum StatsRange: String, CaseIterable, Identifiable {
    case month
    case year

    var id: String { rawValue }
    var title: String { self == .month ? "按月" : "按年" }
}

struct StatsView: View {
    @Query(sort: \Entry.date, order: .reverse) private var allEntries: [Entry]
    @Binding var month: Date
    @State private var kind: EntryKind = .expense
    @State private var range: StatsRange = .month

    private var year: Int { Calendar.current.component(.year, from: month) }
    private var currentYear: Int { Calendar.current.component(.year, from: Date()) }

    private var totals: [CategoryTotal] {
        let selectedYear = year
        let entries = allEntries.filter { entry in
            range == .month
                ? Month.contains(entry.date, month: month)
                : Calendar.current.component(.year, from: entry.date) == selectedYear
        }
        return CategoryTotal.make(from: entries, kind: kind)
    }

    var body: some View {
        let items = totals
        return NavigationStack {
            List {
                Section {
                    Picker("范围", selection: $range) {
                        ForEach(StatsRange.allCases) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()

                    if range == .month {
                        MonthPicker(month: $month)
                    } else {
                        yearPicker
                    }

                    Picker("类型", selection: $kind) {
                        ForEach(EntryKind.allCases) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                }

                if items.isEmpty {
                    Section {
                        VStack(spacing: 10) {
                            Image(systemName: "chart.bar.fill")
                                .font(.system(size: 34))
                                .foregroundStyle(Theme.accent)
                            Text("这段时间还没有\(kind.title)")
                                .font(.headline)
                            Text("记一笔后，这里会显示各分类的占比。")
                                .font(.subheadline)
                                .foregroundStyle(Color.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 36)
                    }
                } else {
                    Section("\(kind.title)构成") {
                        pie(items)
                    }
                    Section("分类占比排行") {
                        bars(items)
                    }
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("统计")
        }
    }

    private var yearPicker: some View {
        HStack {
            Button {
                month = Month.shift(month, by: -12)
            } label: {
                Image(systemName: "chevron.left")
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("上一年")

            Spacer()
            Text("\(String(year))年")
                .font(.headline)
                .monospacedDigit()
            Spacer()

            Button {
                month = min(Month.shift(month, by: 12), Month.start(of: Date()))
            } label: {
                Image(systemName: "chevron.right")
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .disabled(year >= currentYear)
            .opacity(year >= currentYear ? 0.35 : 1)
            .accessibilityLabel("下一年")
        }
        .buttonStyle(.plain)
    }

    private func pie(_ items: [CategoryTotal]) -> some View {
        VStack(spacing: 18) {
            Chart(items) { item in
                SectorMark(
                    angle: .value("占比", item.share),
                    angularInset: 1
                )
                .foregroundStyle(item.category.color)
            }
            .chartLegend(.hidden)
            .frame(height: 220)
            .accessibilityHidden(true)

            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 10) {
                ForEach(items) { item in
                    HStack(spacing: 8) {
                        Circle()
                            .fill(item.category.color)
                            .frame(width: 10, height: 10)
                        Text(item.category.title)
                        Spacer(minLength: 4)
                        Text(item.percentText)
                            .fontWeight(.semibold)
                            .monospacedDigit()
                    }
                    .font(.subheadline)
                    .padding(.trailing, 12)
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .padding(.vertical, 12)
    }

    private func bars(_ items: [CategoryTotal]) -> some View {
        let largest = items.first?.share ?? 1
        return Chart(items) { item in
            BarMark(
                x: .value("占比", item.share),
                y: .value("分类", item.category.title),
                height: .fixed(20)
            )
            .foregroundStyle(item.category.color)
            .cornerRadius(5)
            .annotation(position: .trailing) {
                Text(item.percentText)
                    .font(.caption)
                    .monospacedDigit()
                    .foregroundStyle(Color.secondary)
            }
        }
        .chartXScale(domain: 0...(largest * 1.25))
        .chartXAxis(.hidden)
        .chartLegend(.hidden)
        .frame(height: CGFloat(items.count) * 40 + 16)
        .padding(.vertical, 8)
    }
}
