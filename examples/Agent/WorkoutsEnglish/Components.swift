import SwiftUI
import Charts

extension View {
    func cardRow() -> some View {
        self
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
    }

    func cardSurface() -> some View {
        self
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 22))
    }
}

struct ActivityCard: View {
    let calories: Int
    let minutes: Int
    let count: Int
    let goalCalories: Int
    let goalMinutes: Int
    let goalCount: Int

    var body: some View {
        let ringWidth = 15.0 // @tune 8...20 step 1
        let ringGap = 3.0 // @tune 0...8 step 1
        let step = (ringWidth + ringGap) * 2

        HStack(spacing: 20) {
            ZStack {
                ActivityRing(progress: ratio(calories, goalCalories), color: Theme.move, width: ringWidth)
                    .frame(width: 150, height: 150)
                ActivityRing(progress: ratio(minutes, goalMinutes), color: Theme.time, width: ringWidth)
                    .frame(width: 150 - step, height: 150 - step)
                ActivityRing(progress: ratio(count, goalCount), color: Theme.count, width: ringWidth)
                    .frame(width: 150 - step * 2, height: 150 - step * 2)
            }
            .frame(width: 150, height: 150)
            .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 12) {
                metric("Energy", value: calories, goal: goalCalories, unit: "kcal", color: Theme.move)
                metric("Time", value: minutes, goal: goalMinutes, unit: "min", color: Theme.time)
                metric("Workouts", value: count, goal: goalCount, unit: "", color: Theme.count)
            }
            Spacer(minLength: 0)
        }
        .cardSurface()
    }

    private func ratio(_ value: Int, _ goal: Int) -> Double {
        Double(value) / Double(max(goal, 1))
    }

    private func metric(_ title: String, value: Int, goal: Int, unit: String, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 6) {
                Circle()
                    .fill(color)
                    .frame(width: 8, height: 8)
                Text(title)
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Text("\(value)")
                .font(.system(.title2, design: .rounded).bold())
                .monospacedDigit()
            Text("Goal \(goal) \(unit)")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .accessibilityElement(children: .combine)
    }
}

struct ActivityRing: View {
    let progress: Double
    let color: Color
    let width: Double
    @State private var shown = 0.0

    var body: some View {
        ZStack {
            Circle()
                .stroke(color.opacity(0.18), lineWidth: width)
            Circle()
                .trim(from: 0, to: min(shown, 1))
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .opacity(shown > 0 ? 1 : 0)
        }
        .padding(width / 2)
        .onAppear {
            withAnimation(.easeOut(duration: 0.9)) { shown = progress }
        }
        .onChange(of: progress) { _, value in
            withAnimation(.easeOut(duration: 0.6)) { shown = value }
        }
    }
}

struct WeekChartCard: View {
    let days: [DayTotal]

    var body: some View {
        let total = days.reduce(0) { $0 + $1.minutes }
        let peak = max(days.map(\.minutes).max() ?? 0, 50)
        let top = Double(peak) * 1.2

        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text("This week")
                    .font(.headline)
                Spacer()
                Text("\(total) min total")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }

            Chart(days) { day in
                BarMark(
                    x: .value("Day", day.label),
                    y: .value("Minutes", day.minutes),
                    width: .fixed(22)
                )
                .foregroundStyle(day.isToday ? Theme.move : Theme.move.opacity(0.35))
                .cornerRadius(6)
                .annotation(position: .top) {
                    if day.minutes > 0 {
                        Text("\(day.minutes)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .chartYScale(domain: 0...top)
            .chartYAxis(.hidden)
            .frame(height: 170)
        }
        .cardSurface()
    }
}

struct WorkoutListItem: View {
    let workout: Workout
    let onEdit: () -> Void
    let onDelete: () -> Void

    var body: some View {
        Button(action: onEdit) {
            HStack(spacing: 14) {
                Image(systemName: workout.kind.symbol)
                    .font(.title3)
                    .foregroundStyle(workout.kind.color)
                    .frame(width: 46, height: 46)
                    .background(workout.kind.color.opacity(0.15), in: Circle())

                VStack(alignment: .leading, spacing: 3) {
                    Text(workout.kind.name)
                        .font(.headline)
                    Text(WorkoutStats.dateText(workout.date))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if !workout.note.isEmpty {
                        Text(workout.note)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 3) {
                    Text("\(workout.minutes) min")
                        .font(.headline)
                    Text("\(workout.calories) kcal")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .monospacedDigit()
            }
            .foregroundStyle(.primary)
            .cardSurface()
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .cardRow()
        .swipeActions(edge: .trailing) {
            Button(role: .destructive, action: onDelete) {
                Label("Delete", systemImage: "trash")
            }
        }
    }
}
