import SwiftUI

struct StatsView: View {
    @Environment(HabitStore.self) private var store

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        let month = store.today / 100
        let total = store.tally(month: month)
        let best = store.habits.map(\.bestStreak).max() ?? 0

        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    LazyVGrid(columns: columns, spacing: 12) {
                        StatTile(title: "Completion", value: "\(percent(total.rate))", unit: "%",
                                 icon: "target", color: Theme.jade)
                        StatTile(title: "Check-ins", value: "\(total.done)", unit: "",
                                 icon: "checkmark.seal.fill", color: Theme.palette[1])
                        StatTile(title: "Best streak", value: "\(best)", unit: best == 1 ? "day" : "days",
                                 icon: "flame.fill", color: Theme.flame)
                        StatTile(title: "Perfect days", value: "\(store.perfectDays(month: month))", unit: "",
                                 icon: "crown.fill", color: Theme.palette[4])
                    }
                    WeekBars()
                    habitList(month: month)
                }
                .padding(16)
            }
            .background(ScreenBackground())
            .navigationTitle("Stats")
        }
    }

    private func percent(_ rate: Double) -> Int { Int((rate * 100).rounded()) }

    private func habitList(month: Int) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Habits this month")
                .font(.headline)
            if store.habits.isEmpty {
                Text("Add a habit to see its completion and streak")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            ForEach(store.habits) { habit in
                let tally = store.tally(month: month, habitID: habit.id)
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 10) {
                        HabitIcon(habit: habit, size: 32)
                        Text(habit.name)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                        Spacer()
                        Text("\(percent(tally.rate))%")
                            .font(.subheadline.bold())
                            .monospacedDigit()
                    }
                    GeometryReader { proxy in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.primary.opacity(0.08))
                            Capsule().fill(habit.color)
                                .frame(width: proxy.size.width * tally.rate)
                        }
                    }
                    .frame(height: 8)
                    Text("\(tally.done)/\(tally.total) days · Streak \(habit.currentStreak(today: store.today)) · Best \(habit.bestStreak)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .card()
    }
}

struct StatTile: View {
    let title: String
    let value: String
    let unit: String
    let icon: String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Image(systemName: icon)
                .font(.title3)
                .foregroundStyle(color)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value)
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .monospacedDigit()
                Text(unit)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
            }
            Text(title)
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .card()
        .accessibilityElement(children: .combine)
    }
}

struct WeekBars: View {
    @Environment(HabitStore.self) private var store

    var body: some View {
        let barHeight = 110.0 // @tune 60...200 step 10
        VStack(alignment: .leading, spacing: 14) {
            Text("Last 7 days")
                .font(.headline)
            HStack(alignment: .bottom, spacing: 10) {
                ForEach(0..<7, id: \.self) { index in
                    let day = Day.add(index - 6, to: store.today)
                    let tally = store.tally(on: day)
                    VStack(spacing: 6) {
                        Text("\(tally.done)")
                            .font(.caption.bold())
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                        ZStack(alignment: .bottom) {
                            RoundedRectangle(cornerRadius: 9)
                                .fill(Color.primary.opacity(0.06))
                            RoundedRectangle(cornerRadius: 9)
                                .fill(day == store.today ? Theme.flame : Theme.jade)
                                .frame(height: barHeight * tally.rate)
                        }
                        .frame(height: barHeight)
                        Text(day == store.today ? "Today" : Day.weekdayNames[Day.weekdayIndex(day)])
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Day.title(day))
                    .accessibilityValue("\(tally.done) of \(tally.total) done")
                }
            }
        }
        .card()
    }
}
