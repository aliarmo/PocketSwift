import SwiftUI

struct CalendarView: View {
    @Environment(HabitStore.self) private var store
    @State private var month = Day.key(Date()) / 100
    @State private var selectedDay = Day.key(Date())
    @State private var filterID: UUID?

    private var filter: Habit? { store.habits.first { $0.id == filterID } }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    filterBar
                    VStack(spacing: 14) {
                        monthHeader
                        MonthHeatmap(month: month, habit: filter, selectedDay: $selectedDay)
                        legend
                    }
                    .card()
                    dayDetail
                }
                .padding(16)
            }
            .background(ScreenBackground())
            .navigationTitle("Calendar")
        }
    }

    private var filterBar: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip("All", color: Theme.jade, selected: filter == nil) { filterID = nil }
                ForEach(store.habits) { habit in
                    chip(habit.name, color: habit.color, selected: filterID == habit.id) {
                        filterID = habit.id
                    }
                }
            }
        }
        .scrollIndicators(.hidden)
    }

    private func chip(_ title: String, color: Color, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.semibold))
                .lineLimit(1)
                .foregroundStyle(selected ? Color.white : Color.primary)
                .padding(.horizontal, 16)
                .frame(minHeight: 44)
                .background(Capsule().fill(selected ? color : Color.primary.opacity(0.07)))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var monthHeader: some View {
        let isCurrent = month >= store.today / 100
        return HStack {
            Text("\(Day.monthNames[month % 100 - 1]) \(String(month / 100))")
                .font(.title3.bold())
            Spacer()
            monthButton("chevron.left", label: "Previous month") { changeMonth(-1) }
            monthButton("chevron.right", label: "Next month") { changeMonth(1) }
                .disabled(isCurrent)
                .opacity(isCurrent ? 0.3 : 1)
        }
    }

    private func monthButton(_ icon: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.headline)
                .foregroundStyle(Theme.jade)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func changeMonth(_ value: Int) {
        month = Day.shift(month: month, by: value)
        selectedDay = month == store.today / 100 ? store.today : month * 100 + 1
    }

    private var legend: some View {
        HStack(spacing: 5) {
            Text("\(store.tally(month: month, habitID: filter?.id).done) check-ins this month")
            Spacer()
            Text("Less")
            ForEach(0..<5, id: \.self) { level in
                RoundedRectangle(cornerRadius: 4)
                    .fill(MonthHeatmap.shade(Double(level) / 4, color: filter?.color ?? Theme.jade))
                    .frame(width: 14, height: 14)
            }
            Text("More")
        }
        .font(.caption)
        .foregroundStyle(.secondary)
    }

    private var dayDetail: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(Day.title(selectedDay))
                .font(.headline)
            if store.habits.isEmpty {
                Text("Add a habit in Today first")
                    .foregroundStyle(.secondary)
            } else {
                Text(selectedDay == store.today ? "Tap a circle to check in" : "Tap a circle to add or undo a check-in")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                ForEach(store.habits.filter { filter == nil || $0.id == filterID }) { habit in
                    HStack(spacing: 12) {
                        HabitIcon(habit: habit, size: 36)
                        Text(habit.name)
                            .lineLimit(1)
                        Spacer()
                        CheckButton(habit: habit, isDone: habit.done.contains(selectedDay)) {
                            store.toggle(habit.id, on: selectedDay)
                        }
                    }
                }
            }
        }
        .card()
    }
}

struct MonthHeatmap: View {
    @Environment(HabitStore.self) private var store
    let month: Int
    let habit: Habit?
    @Binding var selectedDay: Int

    static func shade(_ rate: Double, color: Color) -> Color {
        rate <= 0 ? Color.primary.opacity(0.07) : color.opacity(0.25 + 0.75 * min(rate, 1))
    }

    var body: some View {
        let cellRadius = 11.0 // @tune 0...22 step 1
        let days = Day.days(inMonth: month)
        let leading = Day.weekdayIndex(days[0])
        let slots: [Int] = Array(repeating: 0, count: leading) + days
        let rows = (slots.count + 6) / 7

        VStack(spacing: 5) {
            HStack(spacing: 5) {
                ForEach(Day.weekdayNames, id: \.self) { name in
                    Text(name)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity)
                }
            }
            ForEach(0..<rows, id: \.self) { row in
                HStack(spacing: 5) {
                    ForEach(0..<7, id: \.self) { column in
                        let index = row * 7 + column
                        if index < slots.count && slots[index] > 0 {
                            cell(slots[index], radius: cellRadius)
                        } else {
                            Color.clear.frame(maxWidth: .infinity).frame(height: 44)
                        }
                    }
                }
            }
        }
    }

    private func cell(_ day: Int, radius: Double) -> some View {
        let tally = store.tally(on: day, habitID: habit?.id)
        let isFuture = day > store.today
        return Button { selectedDay = day } label: {
            Text("\(day % 100)")
                .font(.subheadline.weight(day == store.today ? .heavy : .medium))
                .monospacedDigit()
                .foregroundStyle(tally.rate > 0.5 ? Color.white : Color.primary)
                .frame(maxWidth: .infinity)
                .frame(height: 44)
                .background(
                    RoundedRectangle(cornerRadius: radius)
                        .fill(Self.shade(tally.rate, color: habit?.color ?? Theme.jade))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: radius)
                        .strokeBorder(day == selectedDay ? Color.primary : Color.clear, lineWidth: 2)
                )
                .opacity(isFuture ? 0.35 : 1)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(isFuture)
        .accessibilityLabel(Day.title(day))
        .accessibilityValue("\(tally.done) of \(tally.total) done")
    }
}
