import SwiftUI

enum WorkoutKind: String, Codable, CaseIterable, Identifiable {
    case run, walk, cycle, strength, yoga, hiit, stretch

    var id: String { rawValue }

    var name: String {
        switch self {
        case .run: return "跑步"
        case .walk: return "步行"
        case .cycle: return "骑行"
        case .strength: return "力量"
        case .yoga: return "瑜伽"
        case .hiit: return "HIIT"
        case .stretch: return "拉伸"
        }
    }

    var symbol: String {
        switch self {
        case .run: return "figure.run"
        case .walk: return "figure.walk"
        case .cycle: return "figure.outdoor.cycle"
        case .strength: return "dumbbell.fill"
        case .yoga: return "figure.mind.and.body"
        case .hiit: return "flame.fill"
        case .stretch: return "figure.cooldown"
        }
    }

    var color: Color {
        switch self {
        case .run: return Theme.move
        case .walk: return Theme.time
        case .cycle: return Theme.count
        case .strength: return .indigo
        case .yoga: return .purple
        case .hiit: return .orange
        case .stretch: return .teal
        }
    }

    /// 每分钟大致消耗的千卡
    var caloriesPerMinute: Double {
        switch self {
        case .run: return 10
        case .walk: return 4
        case .cycle: return 8
        case .strength: return 6
        case .yoga: return 3
        case .hiit: return 11
        case .stretch: return 2.5
        }
    }

    func estimatedCalories(minutes: Int) -> Int {
        Int((caloriesPerMinute * Double(minutes)).rounded())
    }
}

struct Workout: Codable, Identifiable, Equatable {
    var id = UUID()
    var kind: WorkoutKind
    var minutes: Int
    var calories: Int
    var date: Date
    var note: String
}

enum WorkoutStorage {
    static let key = "workouts"

    static func decode(_ json: String) -> [Workout] {
        guard let data = json.data(using: .utf8),
              let items = try? JSONDecoder().decode([Workout].self, from: data) else { return [] }
        return items.sorted { $0.date > $1.date }
    }

    static func encode(_ workouts: [Workout]) -> String {
        guard let data = try? JSONEncoder().encode(workouts) else { return "[]" }
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    static func saving(_ workout: Workout, in json: String) -> String {
        var items = decode(json)
        if let index = items.firstIndex(where: { $0.id == workout.id }) {
            items[index] = workout
        } else {
            items.append(workout)
        }
        return encode(items)
    }

    static func deleting(_ workout: Workout, in json: String) -> String {
        encode(decode(json).filter { $0.id != workout.id })
    }

    static func samples(now: Date = Date()) -> [Workout] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)

        func make(_ daysAgo: Int, _ hour: Int, _ kind: WorkoutKind, _ minutes: Int, _ note: String) -> Workout {
            var date = max(today, now.addingTimeInterval(-3600))
            if daysAgo > 0 {
                let day = calendar.date(byAdding: .day, value: -daysAgo, to: today) ?? today
                date = calendar.date(byAdding: .hour, value: hour, to: day) ?? day
            }
            return Workout(kind: kind, minutes: minutes,
                           calories: kind.estimatedCalories(minutes: minutes),
                           date: date, note: note)
        }

        return [
            make(0, 0, .run, 25, "轻松跑"),
            make(1, 19, .strength, 45, "上肢训练"),
            make(2, 7, .cycle, 30, ""),
            make(3, 20, .yoga, 40, "睡前放松"),
            make(5, 18, .hiit, 20, ""),
            make(6, 9, .walk, 50, "公园散步")
        ]
    }
}

struct DayTotal: Identifiable {
    let date: Date
    let label: String
    let minutes: Int
    let isToday: Bool
    var id: Date { date }
}

enum WorkoutStats {
    /// 周一至周日的每日训练分钟数
    static func week(_ workouts: [Workout], now: Date) -> [DayTotal] {
        let calendar = Calendar.current
        let today = calendar.startOfDay(for: now)
        let offset = (calendar.component(.weekday, from: today) + 5) % 7
        let labels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
        return labels.indices.map { index in
            let day = calendar.date(byAdding: .day, value: index - offset, to: today) ?? today
            let total = workouts
                .filter { calendar.isDate($0.date, inSameDayAs: day) }
                .reduce(0) { $0 + $1.minutes }
            return DayTotal(date: day, label: labels[index], minutes: total, isToday: index == offset)
        }
    }

    static func dateText(_ date: Date) -> String {
        let calendar = Calendar.current
        let parts = calendar.dateComponents([.month, .day, .hour, .minute], from: date)
        let time = String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
        if calendar.isDateInToday(date) { return "今天 \(time)" }
        if calendar.isDateInYesterday(date) { return "昨天 \(time)" }
        return "\(parts.month ?? 1)月\(parts.day ?? 1)日 \(time)"
    }
}
