import SwiftUI

struct WeekView: View {
    @Environment(\.colorScheme) private var scheme
    @AppStorage(StoreKey.entries) private var entriesJSON = "[]"
    @AppStorage(StoreKey.goal) private var goal = Defaults.goal

    @State private var offset = 0
    @State private var selected = Date()

    private var theme: Theme { Theme(scheme) }

    var body: some View {
        let all = WaterLog.decode(entriesJSON)
        let days = DateText.week(offset: offset, now: Date())
        let totals = days.map { WaterLog.total(WaterLog.entries(all, on: $0)) }

        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("每周记录")
                    .font(.system(.largeTitle, design: .rounded))
                    .fontWeight(.bold)
                    .foregroundStyle(theme.ink)

                VStack(spacing: 16) {
                    weekSwitcher(days)
                    HStack(alignment: .bottom, spacing: 6) {
                        ForEach(Array(days.enumerated()), id: \.offset) { index, day in
                            dayColumn(day, total: totals[index])
                        }
                    }
                }
                .padding(14)
                .background(theme.card)
                .clipShape(RoundedRectangle(cornerRadius: 22))

                summary(totals)
                dayDetail(WaterLog.entries(all, on: selected))
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 12)
        }
        .background(theme.background.ignoresSafeArea())
    }

    private func weekSwitcher(_ days: [Date]) -> some View {
        HStack {
            Button { changeWeek(by: -1) } label: {
                Image(systemName: "chevron.left").frame(width: 44, height: 44)
            }
            .accessibilityLabel("上一周")
            Spacer()
            VStack(spacing: 2) {
                Text(offset == 0 ? "本周" : (offset == -1 ? "上周" : "\(-offset) 周前"))
                    .font(.headline)
                    .foregroundStyle(theme.ink)
                if let first = days.first, let last = days.last {
                    Text("\(DateText.monthDay(first)) – \(DateText.monthDay(last))")
                        .font(.caption)
                        .foregroundStyle(theme.muted)
                }
            }
            Spacer()
            Button { changeWeek(by: 1) } label: {
                Image(systemName: "chevron.right").frame(width: 44, height: 44)
            }
            .disabled(offset == 0)
            .opacity(offset == 0 ? 0.3 : 1)
            .accessibilityLabel("下一周")
        }
        .foregroundStyle(theme.accent)
    }

    private func dayColumn(_ day: Date, total: Int) -> some View {
        let isSelected = Calendar.current.isDate(day, inSameDayAs: selected)
        let reached = total >= goal
        return Button {
            selected = day
        } label: {
            VStack(spacing: 6) {
                Text(total > 0 ? "\(total)" : "–")
                    .font(.caption2)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .foregroundStyle(theme.muted)
                MiniGlass(level: Double(total) / Double(max(goal, 1)), theme: theme)
                    .frame(height: 96)
                    .padding(.horizontal, 3)
                Text(DateText.weekday(day))
                    .font(.subheadline)
                    .fontWeight(isSelected ? .bold : .regular)
                    .foregroundStyle(theme.ink)
                Image(systemName: "checkmark.circle.fill")
                    .font(.caption)
                    .foregroundStyle(theme.coral)
                    .opacity(reached ? 1 : 0)
            }
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(isSelected ? theme.background : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel("周\(DateText.weekday(day))，\(total) 毫升\(reached ? "，已达标" : "")")
    }

    private func summary(_ totals: [Int]) -> some View {
        let recorded = totals.filter { $0 > 0 }
        let sum = totals.reduce(0, +)
        let average = recorded.isEmpty ? 0 : sum / recorded.count
        let reached = totals.filter { $0 >= goal }.count
        return HStack(alignment: .top) {
            stat("\(average) ml", "记录日平均")
            stat("\(reached) 天", "达标")
            stat(String(format: "%.1f L", Double(sum) / 1000), "全周合计")
        }
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(.system(.title3, design: .rounded))
                .fontWeight(.bold)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .foregroundStyle(theme.ink)
            Text(label)
                .font(.caption)
                .foregroundStyle(theme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func dayDetail(_ entries: [DrinkEntry]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(DateText.monthDay(selected)) 周\(DateText.weekday(selected))")
                .font(.headline)
                .foregroundStyle(theme.ink)
            if entries.isEmpty {
                Text("这一天没有喝水记录")
                    .font(.subheadline)
                    .foregroundStyle(theme.muted)
                    .padding(.vertical, 12)
            } else {
                VStack(spacing: 0) {
                    ForEach(entries) { entry in
                        HStack {
                            Text(DateText.clock(DateText.minutes(entry.date)))
                                .monospacedDigit()
                                .foregroundStyle(theme.muted)
                            Text("\(entry.amount) ml")
                                .fontWeight(.semibold)
                                .foregroundStyle(theme.ink)
                                .padding(.leading, 8)
                            Spacer()
                            Button { delete(entry) } label: {
                                Image(systemName: "trash")
                                    .foregroundStyle(theme.muted)
                                    .frame(width: 44, height: 48)
                                    .contentShape(Rectangle())
                            }
                            .accessibilityLabel("删除这条记录")
                        }
                        .padding(.leading, 16)
                        .padding(.trailing, 4)
                        if entry.id != entries.last?.id {
                            Divider().padding(.leading, 16)
                        }
                    }
                }
                .background(theme.card)
                .clipShape(RoundedRectangle(cornerRadius: 18))
            }
        }
    }

    private func changeWeek(by step: Int) {
        offset = min(offset + step, 0)
        let days = DateText.week(offset: offset, now: Date())
        selected = offset == 0 ? Date() : (days.last ?? Date())
    }

    private func delete(_ entry: DrinkEntry) {
        var all = WaterLog.decode(entriesJSON)
        all.removeAll { $0.id == entry.id }
        entriesJSON = WaterLog.encode(all)
    }
}
