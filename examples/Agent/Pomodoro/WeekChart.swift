import SwiftUI

struct WeekChart: View {
    let days: [DayRecord]

    private let barHeight: CGFloat = 44

    private var total: Int {
        days.reduce(0) { $0 + $1.count }
    }

    private var maxCount: Int {
        max(days.map(\.count).max() ?? 0, 1)
    }

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text("最近 7 天")
                Spacer()
                Text("共 \(total) 个")
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)

            HStack(alignment: .bottom, spacing: 8) {
                ForEach(days) { day in
                    column(for: day)
                }
            }
            .animation(.spring(duration: 0.5), value: total)
        }
    }

    private func column(for day: DayRecord) -> some View {
        let color = PomodoroPhase.focus.color
        let height = max(barHeight * CGFloat(day.count) / CGFloat(maxCount), 4)
        let fill = day.count == 0
            ? Color.primary.opacity(0.12)
            : color.opacity(day.isToday ? 1 : 0.5)

        return VStack(spacing: 4) {
            Text("\(day.count)")
                .font(.caption.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(day.count == 0 ? Color.secondary : Color.primary)
            RoundedRectangle(cornerRadius: min(height / 2, 6))
                .fill(fill)
                .frame(maxWidth: 26)
                .frame(height: height)
            Text(day.label)
                .font(.caption2.weight(day.isToday ? .bold : .regular))
                .foregroundStyle(day.isToday ? color : Color.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .frame(minHeight: barHeight + 36, alignment: .bottom)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(day.label)
        .accessibilityValue("\(day.count) 个番茄")
    }
}
